// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { applyBrand } from '@iraven/odin-ui';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { http, HttpResponse } from 'msw';
import { describe, expect, test, vi } from 'vitest';

import { createAuth, REFRESH_KEY } from './auth/oidc';
import type { Locks } from './auth/tab';
import { portal } from './mocks/app';
import { at, keepSession } from './mocks/fake';
import { pages } from './router';

vi.mock('@iraven/odin-ui', async (original) => ({
  ...(await original<typeof import('@iraven/odin-ui')>()),
  applyBrand: vi.fn(),
}));

const app = portal();

const title = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

/** Every name in the navigation and in the user's menu. */
async function everywhere(): Promise<string[]> {
  const links = screen
    .queryAllByRole('navigation')
    .flatMap((nav) => within(nav).queryAllByRole('link'))
    .map((link) => link.textContent);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'My account' }));
  const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
  await user.keyboard('{Escape}');
  return [...links, ...items];
}

const parts = [
  { setting: 'show_safe', label: 'My files', paths: ['/safe', '/safe/notes', '/safe/files'] },
  { setting: 'show_usage', label: 'My usage', paths: ['/usage'] },
  { setting: 'show_keys', label: 'My keys', paths: ['/account/keys'] },
  { setting: 'show_access', label: 'Who saw my data', paths: ['/access'] },
];

test('beside an app of its own, /account leads into the app and the profile has its own address', async () => {
  app.settings({ home: 'https://app.example/start' });
  keepSession();
  await app.open('/account');
  await title(/^Welcome to /);
  const open = screen.getByRole('link', { name: /^Open / });
  expect(open.getAttribute('href')).toBe('https://app.example/start');
  expect((await axe.run(document.body)).violations).toEqual([]);
  await userEvent.click(screen.getByRole('link', { name: 'Profile' }));
  await title('Profile');
  expect(window.location.pathname).toBe('/account/profile');
  const mine = screen.getByRole('link', { name: 'My account' });
  expect(mine.getAttribute('aria-current')).toBe('page');
});

describe('parts', () => {
  test.each(parts)(
    'PartSwitchedOff_NotInNavigation_NotByAddress ($setting)',
    async ({ setting, label, paths }) => {
      keepSession();
      await app.open('/account');
      await title('Profile');
      expect(await everywhere()).toContain(label);

      app.settings({ [setting]: false });
      await app.open('/account');
      await title('Profile');
      const shown = await everywhere();
      expect(shown).not.toContain(label);
      // The others stay.
      for (const other of parts.filter((part) => part.setting !== setting)) {
        expect(shown).toContain(other.label);
      }
      for (const path of paths) {
        keepSession();
        await app.open(path);
        expect(await title('Page not found')).toBeTruthy();
      }
    },
  );
});

test('NotInstalled_OnePage', async () => {
  const closed = ['/', '/safe', '/account', '/register', '/callback', '/nothing'];
  for (const state of ['fresh', 'setup']) {
    app.answers.install = () => HttpResponse.json({ state, version: '1.0.0' });
    for (const path of state === 'fresh' ? [...closed, '/signin', '/verify'] : closed) {
      keepSession();
      app.asked.length = 0;
      await app.open(path);
      expect(await title('This installation is being set up')).toBeTruthy();
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
      expect(app.asked.filter((one) => one.startsWith('/heimdall'))).toEqual([]);
    }
  }
  expect(app.went).toEqual([]);
});

test('Home_FollowsSetting', async () => {
  const cases = [
    { settings: {} },
    { settings: { home: 'safe' } },
    { settings: { home: 'account' } },
    { settings: { home: 'safe', show_safe: false } },
    { settings: { home: 'http://plain.example' } },
  ];
  for (const { settings } of cases) {
    app.settings(settings);
    keepSession();
    await app.open('/');
    expect(await title(/^Good (morning|afternoon|evening)/)).toBeTruthy();
    expect(window.location.pathname).toBe('/');
  }
  expect(app.went).toEqual([]);

  app.settings({ home: 'https://app.example/start' });
  keepSession();
  await app.open('/');
  await waitFor(() => expect(app.went).toContain('https://app.example/start'));

  // Without a session: the sign-in.
  window.sessionStorage.clear();
  app.went.length = 0;
  await app.open('/');
  await waitFor(() => expect(app.went).toHaveLength(1));
  const to = new URL(app.went[0]!);
  expect(to.pathname).toBe('/heimdall/authorize');
  expect(to.searchParams.get('client_id')).toBe('cli_draupnir');
  expect(to.searchParams.get('redirect_uri')).toBe(`${window.location.origin}/callback`);
});

test('coming back from the sign-in shows the page that was asked for', async () => {
  await app.open('/account/keys');
  await waitFor(() => expect(app.went).toHaveLength(1));
  const state = new URL(app.went[0]!).searchParams.get('state')!;
  await app.open(`/callback?code=c&state=${state}`);
  expect(await title('My keys')).toBeTruthy();
  expect(window.location.pathname).toBe('/account/keys');
  expect(window.location.search).toBe('');
});

test('a sign-in that comes back wrong says so and offers another try', async () => {
  await app.open('/callback?code=c&state=unknown');
  expect((await screen.findByRole('alert')).textContent).toBe('Signing in did not work.');
  expect(window.location.search).toBe('');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Start again' }));
  await waitFor(() => expect(app.went).toHaveLength(1));
  expect(new URL(app.went[0]!).pathname).toBe('/heimdall/authorize');
});

/** A browser that cannot be sent to Heimdall for the first `times` tries. */
function lost(times = 1) {
  const went: string[] = [];
  const go = (url: string) => {
    if (times-- > 0) throw new Error('no way out');
    went.push(url);
  };
  return { went, go };
}

/** The locks of the browser, as far as a tab uses them; `held` delays the first answer. */
function locks(held: Promise<void> = Promise.resolve()): Locks {
  const taken = new Set<string>();
  const request = async (name: string, _: unknown, work: (lock: object | null) => unknown) => {
    await held;
    const free = !taken.has(name);
    taken.add(name);
    return work(free ? {} : null);
  };
  return { request: request as unknown as Locks['request'] };
}

const failed = { status: 'loading', error: { code: 'internal' } };

test('a sign-in that fails after the start has ended stays, and the next try goes', async () => {
  const { went, go } = lost();
  const auth = createAuth({ go, locks: locks() });
  await auth.start();
  expect(auth.state()).toEqual({ status: 'signed_out' });
  await auth.signIn('/usage');
  expect(auth.state()).toMatchObject(failed);
  await auth.start();
  expect(auth.state()).toEqual({ status: 'signed_out' });
  await auth.signIn('/usage');
  expect(went).toHaveLength(1);
});

test('a sign-in that fails before the start has ended is not covered by it', async () => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  window.sessionStorage.setItem('odin.portal.tab', 'mine');
  const { went, go } = lost();
  const auth = createAuth({ go, locks: locks(held) });
  const starting = auth.start();
  await auth.signIn('/usage');
  expect(auth.state()).toMatchObject(failed);
  release();
  await starting;
  expect(auth.state()).toMatchObject(failed);
  // Another press on a page that signs in by itself is a new try too.
  await auth.signIn('/usage');
  expect(went).toHaveLength(1);
  expect(auth.state()).toEqual({ status: 'loading' });
});

test('another try after a failed start keeps the session of the tab', async () => {
  window.sessionStorage.setItem(REFRESH_KEY, 'refresh-0');
  const server = app.server;
  server.use(http.post(at('/heimdall/token'), () => HttpResponse.error(), { once: true }));
  const auth = createAuth({ go: () => {}, locks: locks() });
  await auth.start();
  expect(auth.state()).toMatchObject(failed);
  await auth.start();
  expect(auth.state()).toMatchObject({ status: 'signed_in' });
});

test('a failed way to the sign-in is said on the page, and Start again goes', async () => {
  vi.spyOn(app.went, 'push').mockImplementationOnce(() => {
    throw new Error('no way out');
  });
  await app.open('/account/keys');
  expect((await screen.findByRole('alert')).textContent).toBe('Signing in did not work.');
  expect(app.went).toHaveLength(0);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Start again' }));
  await waitFor(() => expect(app.went).toHaveLength(1));
  expect(new URL(app.went[0]!).pathname).toBe('/heimdall/authorize');
});

test('BrandApplied', async () => {
  const colour = `#${'123456'}`;
  let answer: (response: Response) => void = () => {};
  app.answers.brand = () => new Promise<Response>((resolve) => (answer = resolve));
  // Menus of earlier tests leave their own; none may come with the brand.
  const styles = document.querySelectorAll('style').length;
  const opened = app.open('/signed-out');
  await waitFor(() => expect(app.asked).toContain('/odin/v1/brand'));
  // Nothing is shown before the brand is known.
  expect(app.element()?.childElementCount).toBe(0);
  answer(HttpResponse.json({ name: 'Acme', logo_url: '/logo.svg', color: colour }));
  await opened;
  await title('You are signed out');
  expect(applyBrand).toHaveBeenCalledWith(colour);
  expect(document.title).toBe('Acme');
  expect(screen.getByText('Your account at Acme')).toBeTruthy();
  expect(app.element()?.querySelector('img')?.getAttribute('src')).toBe('/logo.svg');
  expect(document.querySelectorAll('style')).toHaveLength(styles);

  const wrong = [
    () => HttpResponse.json({ name: 7, logo_url: 'http://other.example/a.png', color: 'none' }),
    () => new HttpResponse('not json'),
    () => new HttpResponse(null, { status: 500 }),
    () => HttpResponse.error(),
  ];
  for (const bad of wrong) {
    vi.mocked(applyBrand).mockClear();
    app.answers.brand = bad;
    app.answers.portal = bad;
    await app.open('/signed-out');
    await title('You are signed out');
    expect(applyBrand).not.toHaveBeenCalled();
    expect(document.title).toBe('Odin');
    expect(app.element()?.querySelector('img')).toBeNull();
  }
});

test('the logo: a dark one for the dark theme, and the first where there is none', async () => {
  const shown = () =>
    [...app.element()!.querySelectorAll('img')].map((one) => one.getAttribute('src'));
  app.answers.brand = () =>
    HttpResponse.json({
      name: 'Acme',
      logo_url: '/ink.svg',
      logo_dark_url: '/white.svg',
      color: '',
    });
  await app.open('/signed-out');
  await title('You are signed out');
  expect(shown()).toEqual(['/ink.svg', '/white.svg']);
  app.answers.brand = () => HttpResponse.json({ name: 'Acme', logo_url: '/ink.svg', color: '' });
  await app.open('/signed-out');
  await title('You are signed out');
  expect(shown()).toEqual(['/ink.svg']);
  // An address that is not one of the web is no logo, as with the first.
  app.answers.brand = () =>
    HttpResponse.json({
      name: 'Acme',
      logo_url: '/ink.svg',
      logo_dark_url: 'javascript:1',
      color: '',
    });
  await app.open('/signed-out');
  await title('You are signed out');
  expect(shown()).toEqual(['/ink.svg']);
});

test('the small icon, the touch icon and the manifest: Odin has its own, a customer has the logo', async () => {
  const page = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
  const links = () =>
    [...document.head.querySelectorAll('link')].map((one) =>
      `${one.rel} ${one.getAttribute('href')} ${one.media}`.trim(),
    );
  const head = document.head.innerHTML;
  const odins = [...new DOMParser().parseFromString(page, 'text/html').querySelectorAll('link')];
  try {
    document.head.append(...odins);
    app.answers.brand = () => HttpResponse.json({ name: '', logo_url: '', color: '' });
    await app.open('/signed-out');
    await title('You are signed out');
    expect(links()).toContain('manifest /odin.webmanifest');
    expect(links()).toContain('apple-touch-icon /icons/odin-touch-180.png');
    expect(links().filter((one) => one.startsWith('icon '))).not.toEqual([]);
    for (const one of links()) {
      const file = one.split(' ')[1]!;
      if (file.startsWith('/icons/') || file.endsWith('manifest')) {
        expect(existsSync(resolve(import.meta.dirname, `../public${file}`)), file).toBe(true);
      }
    }

    app.answers.brand = () =>
      HttpResponse.json({
        name: 'Acme',
        logo_url: '/ink.svg',
        logo_dark_url: '/white.svg',
        color: '',
      });
    await app.open('/signed-out');
    await title('You are signed out');
    expect(links().filter((one) => /icon|manifest/.test(one))).toEqual([
      'icon /ink.svg (prefers-color-scheme: light)',
      'icon /white.svg (prefers-color-scheme: dark)',
      'apple-touch-icon /ink.svg',
    ]);
  } finally {
    document.head.innerHTML = head;
  }
});

test('the theme: System until somebody chooses, and it follows the computer', async () => {
  let dark = false;
  const tell = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return dark;
    },
    addEventListener: (_: string, one: () => void) => tell.add(one),
    removeEventListener: (_: string, one: () => void) => tell.delete(one),
  }));
  try {
    window.localStorage.clear();
    await app.open('/signed-out');
    await title('You are signed out');
    const theme = () => document.documentElement.dataset['theme'];
    expect(theme()).toBe('light');
    dark = true;
    act(() => tell.forEach((one) => one()));
    await waitFor(() => expect(theme()).toBe('dark'));

    const user = userEvent.setup();
    const choose = async (name: string) => {
      await user.click(screen.getByRole('button', { name: /^Light or dark: / }));
      await user.click(await screen.findByRole('menuitemradio', { name }));
    };
    await user.click(screen.getByRole('button', { name: /^Light or dark: / }));
    expect(
      (await screen.findByRole('menuitemradio', { name: 'System' })).getAttribute('aria-checked'),
    ).toBe('true');
    await user.keyboard('{Escape}');
    await choose('Light');
    await waitFor(() => expect(theme()).toBe('light'));
    expect(window.localStorage.getItem('odin.theme')).toBe('light');
    await choose('System');
    await waitFor(() => expect(theme()).toBe('dark'));
  } finally {
    vi.unstubAllGlobals();
  }
});

// Colour contrast needs a layout, which jsdom has not; the design package tests its tokens.
async function accessible() {
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((one) => `${one.id}: ${one.help}`)).toEqual([]);
}

describe.each(['light', 'dark'])('axe, %s theme', (theme) => {
  const paths = pages.map((page) => page.path.replace(/:\w+/g, 'a'));

  test.each([...paths, '/nothing'])('axe %s', async (path) => {
    app.settings({ terms_url: '/terms', signin_title: { en: 'Welcome' } });
    window.localStorage.setItem('odin.theme', theme);
    keepSession();
    await app.open(path);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(document.documentElement.dataset['theme']).toBe(theme));
    await accessible();
  });

  test('axe, being set up', async () => {
    app.answers.install = () => HttpResponse.json({ state: 'fresh', version: '1.0.0' });
    window.localStorage.setItem('odin.theme', theme);
    await app.open('/');
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(document.documentElement.dataset['theme']).toBe(theme));
    await accessible();
  });
});
