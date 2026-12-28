// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { portal } from './mocks/app';
import { at, keepSession } from './mocks/fake';

const app = portal();
const sent: { route: string; body: unknown }[] = [];
let printed: unknown[] = [];

const MARKUP = '<img src=x onerror="alert(1)">';
const profile = (over: Record<string, unknown> = {}) => ({
  id: 'usr_1',
  email: 'ada@example.test',
  display_name: 'Ada',
  has_password: true,
  has_totp: false,
  ...over,
});

type Method = 'get' | 'post' | 'patch' | 'delete';

function on(route: `${Method} /${string}`, status: number, body?: JsonBodyType) {
  const [method, path] = route.split(' ') as [Method, string];
  app.server.use(
    http[method](at(path), async ({ request }) => {
      const text = await request.text();
      sent.push({ route, body: text ? JSON.parse(text) : undefined });
      return body === undefined
        ? new HttpResponse(null, { status })
        : HttpResponse.json(body, { status });
    }),
  );
}

const refuse = (route: `${Method} /${string}`, status: number, code: string, details?: object) =>
  on(route, status, { error: { code, message: 'secret server words', request_id: 'r', details } });

const again = (route: `${Method} /${string}`) =>
  refuse(route, 403, 'forbidden', { reason: 'sign_in_again' });

const sentTo = (route: string) => sent.filter((one) => one.route === route);

async function open(path: string, me: Record<string, unknown> = {}) {
  app.answers.me = () => HttpResponse.json(profile(me));
  keepSession();
  await app.open(path);
  await screen.findByRole('heading', { level: 1 });
  return userEvent.setup();
}

const click = async (user: ReturnType<typeof userEvent.setup>, name: string | RegExp) =>
  user.click(await screen.findByRole('button', { name }));

const everything = () =>
  [
    document.body.innerHTML,
    [...document.querySelectorAll('input')].map((one) => one.value).join(' '),
    window.location.href,
    JSON.stringify({ ...window.sessionStorage }),
    JSON.stringify({ ...window.localStorage }),
    app.went.join(' '),
  ].join('\n');

async function accessible() {
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((one) => `${one.id}: ${one.help}`)).toEqual([]);
}

/** The answer to the question before something is removed. */
async function agree(user: ReturnType<typeof userEvent.setup>, name: string) {
  const dialog = await screen.findByRole('dialog', { name });
  await user.click(within(dialog).getByRole('button', { name }));
}

beforeEach(() => {
  sent.length = 0;
  printed = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...words) => void printed.push(...words));
  }
});

afterEach(() => {
  // No answer of the server reaches the console log, and nothing else does either.
  expect(printed.map(String).join(' ')).not.toMatch(/secret|odk_|recovery|server words/i);
  vi.unstubAllGlobals();
});

describe('profile', () => {
  test('saves the name and asks for a new address with the password, which it forgets', async () => {
    on('post /heimdall/v1/me/email', 204);
    const user = await open('/account');
    const name = await screen.findByLabelText('Display name');
    await user.clear(name);
    await user.type(name, 'Ada L{Enter}');
    await waitFor(() => expect(app.saved).toEqual([{ display_name: 'Ada L' }]));
    await user.type(screen.getByLabelText('New email address'), 'new@example.test');
    await user.type(screen.getByLabelText('Password'), 'hunter2-long{Enter}');
    expect(await screen.findByText(/Confirm from the mail/)).toBeTruthy();
    expect(sentTo('post /heimdall/v1/me/email')[0]!.body).toEqual({
      email: 'new@example.test',
      password: 'hunter2-long',
    });
    expect(everything()).not.toContain('hunter2');
    await accessible();
  });

  test('a new sign-in keeps what was typed, once, and no secret', async () => {
    again('post /heimdall/v1/me/email');
    const user = await open('/account');
    await user.type(await screen.findByLabelText('New email address'), 'new@example.test');
    await user.type(screen.getByLabelText('Password'), 'hunter2-long{Enter}');
    await click(user, 'Sign in again');
    await waitFor(() => expect(app.went).toHaveLength(1));
    expect(app.went[0]).toContain('prompt=login');
    expect(everything()).not.toContain('hunter2');
    expect(app.went[0]).not.toContain('example.test');
    expect(window.sessionStorage.getItem('odin.portal.draft')).toContain('new@example.test');

    await open('/account');
    expect(await screen.findByLabelText('New email address')).toHaveProperty(
      'value',
      'new@example.test',
    );
    await waitFor(() => expect(window.sessionStorage.getItem('odin.portal.draft')).toBeNull());
  });

  test('what another user typed is not taken', async () => {
    window.sessionStorage.setItem(
      'odin.portal.draft',
      JSON.stringify({ name: 'profile', user: 'usr_2', fields: { email: 'other@example.test' } }),
    );
    await open('/account');
    expect(await screen.findByLabelText('New email address')).toHaveProperty('value', '');
  });
});

describe('security', () => {
  const none = () => {
    on('get /heimdall/v1/me/passkeys', 200, { passkeys: [] });
    on('get /heimdall/v1/me/identities', 200, { identities: [] });
  };

  // A renewal that Heimdall refuses answers 400, as RFC 6749 says.
  test('a refused renewal signs the person out', async () => {
    let tried = 0;
    app.server.use(
      http.post(at('/heimdall/token'), () => {
        tried += 1;
        return HttpResponse.json({ error: 'invalid_grant' }, { status: 400 });
      }),
    );
    keepSession();
    await app.open('/account');
    await waitFor(() => expect(window.sessionStorage.getItem('odin.portal.refresh')).toBeNull());
    expect(tried).toBe(1);
    expect(screen.queryByText('Signing in did not work.')).toBeNull();
    // The sign-in that follows is waited for: else it arrives in the next test.
    await waitFor(() => expect(app.went).toHaveLength(1));
  });

  test('a wrong current password keeps the person signed in and is sent once', async () => {
    none();
    refuse('post /heimdall/v1/me/password', 401, 'invalid_credentials');
    const user = await open('/account/security');
    await click(user, 'Change password');
    await user.type(await screen.findByLabelText('Current password'), 'wrong-secret');
    await user.type(screen.getByLabelText('New password'), 'another-secret{Enter}');
    expect(await screen.findByText(/do not match/)).toBeTruthy();
    expect(sentTo('post /heimdall/v1/me/password')).toHaveLength(1);
    expect(app.went).toEqual([]);
    expect(window.sessionStorage.getItem('odin.portal.refresh')).toBeTruthy();
    expect(everything()).not.toMatch(/wrong-secret|another-secret/);
    await accessible();
  });

  test('Cancel of the empty password form asks nothing about a passkey name typed beside it', async () => {
    on('get /heimdall/v1/me/passkeys', 200, { passkeys: [] });
    vi.stubGlobal('PublicKeyCredential', class {});
    const user = await open('/account/security', { has_password: true });
    await click(user, 'Add a passkey');
    await user.type(await screen.findByLabelText('Name of the new passkey'), 'Phone');
    await click(user, 'Change password');
    await click(user, 'Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('New password')).toBeNull();
    // The name is still held: leaving the page asks.
    const nav = screen.getAllByRole('link', { name: 'My account' })[0]!;
    await user.click(nav);
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  describe('passkeys', () => {
    const made = { id: 'cred', type: 'public-key', response: { attestationObject: 'b2s' } };
    const asked: CredentialCreationOptions[] = [];
    beforeEach(() => {
      asked.length = 0;
      class Key {
        toJSON = () => made;
      }
      vi.stubGlobal('PublicKeyCredential', Key);
      Object.defineProperty(navigator, 'credentials', {
        configurable: true,
        value: {
          create: async (options: CredentialCreationOptions) => {
            asked.push(options);
            return new Key();
          },
        },
      });
    });
    const options = {
      publicKey: {
        challenge: 'Y2g',
        rp: { id: 'localhost', name: 'Odin' },
        user: { id: 'dXNy', name: 'ada', displayName: 'Ada' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        excludeCredentials: [{ type: 'public-key', id: 'b2xk' }],
      },
    };

    test('a new one is made from the options and sent as the browser writes it', async () => {
      none();
      on('post /heimdall/v1/me/passkeys/options', 200, options);
      on('post /heimdall/v1/me/passkeys', 201, {});
      const user = await open('/account/security');
      await click(user, 'Add a passkey');
      await user.type(await screen.findByLabelText('Name of the new passkey'), 'Phone{Enter}');
      await waitFor(() => expect(sentTo('post /heimdall/v1/me/passkeys')).toHaveLength(1));
      expect(sentTo('post /heimdall/v1/me/passkeys')[0]!.body).toEqual({
        name: 'Phone',
        credential: made,
      });
      expect(asked[0]!.publicKey!.excludeCredentials).toHaveLength(1);
      expect(asked[0]!.publicKey!.pubKeyCredParams).toEqual([{ type: 'public-key', alg: -7 }]);
    });

    test('a code of the authenticator stands in for a new sign-in', async () => {
      none();
      again('post /heimdall/v1/me/passkeys/options');
      const user = await open('/account/security', { has_totp: true });
      await click(user, 'Add a passkey');
      await user.type(await screen.findByLabelText('Name of the new passkey'), 'Phone{Enter}');
      await user.type(await screen.findByLabelText(/Or a code/), '123456{Enter}');
      await waitFor(() => expect(sentTo('post /heimdall/v1/me/passkeys/options')).toHaveLength(2));
      expect(sentTo('post /heimdall/v1/me/passkeys/options')[1]!.body).toEqual({ code: '123456' });
      expect(everything()).not.toContain('123456');
    });

    test('LastSigninMethod_Explained', async () => {
      on('get /heimdall/v1/me/passkeys', 200, { passkeys: [{ id: 'pk_1', name: MARKUP }] });
      on('get /heimdall/v1/me/identities', 200, { identities: [] });
      refuse('delete /heimdall/v1/me/passkeys/pk_1', 409, 'last_signin_method');
      const user = await open('/account/security');
      expect(await screen.findByText(MARKUP)).toBeTruthy();
      expect(document.querySelector('img')).toBeNull();
      await click(user, 'Remove the passkey');
      await agree(user, 'Remove the passkey');
      expect(await screen.findByText(/your only way to sign in/)).toBeTruthy();
    });
  });

  test('a provider that is on is linked, and the reason is told when it was not', async () => {
    on('get /heimdall/v1/me/passkeys', 200, { passkeys: [] });
    on('get /heimdall/v1/me/identities', 200, {
      identities: [],
      available: [{ id: 'prv_1', name: 'Apple', kind: 'apple' }],
    });
    on('post /heimdall/v1/me/identities', 200, { url: 'javascript:alert(1)' });
    const user = await open('/account/security?refused=identity_taken');
    expect(await screen.findByText(/belongs to another account/)).toBeTruthy();
    await click(user, 'Link Apple');
    // Only a web address is followed.
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(sentTo('post /heimdall/v1/me/identities').map((one) => one.body)).toEqual([
      { provider: 'prv_1' },
    ]);

    again('post /heimdall/v1/me/identities');
    await click(user, 'Link Apple');
    expect(await screen.findByRole('button', { name: 'Sign in again' })).toBeTruthy();
    await accessible();
  });

  test('an unlink asks first, and the last way in is explained', async () => {
    on('get /heimdall/v1/me/passkeys', 200, { passkeys: [] });
    on('get /heimdall/v1/me/identities', 200, {
      identities: [{ id: 'idn_1', provider: { name: MARKUP }, last_used_at: null }],
    });
    refuse('delete /heimdall/v1/me/identities/idn_1', 409, 'last_signin_method');
    const user = await open('/account/security');
    await click(user, /^Unlink/);
    expect(sentTo('delete /heimdall/v1/me/identities/idn_1')).toEqual([]);
    await agree(user, `Unlink ${MARKUP}`);
    expect(await screen.findByText(/your only way to sign in/)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  describe('authenticator', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const codes = ['aaaa-recovery-1', 'bbbb-recovery-2'];
    const routes = () => {
      none();
      on('post /heimdall/v1/me/totp', 200, {
        secret,
        uri: `otpauth://totp/Odin:ada?secret=${secret}`,
      });
      on('post /heimdall/v1/me/totp/confirm', 200, { recovery_codes: codes });
    };

    test('RecoveryCodes_ShownOnce', async () => {
      routes();
      const files: Blob[] = [];
      URL.createObjectURL = (data) => (files.push(data as Blob), 'blob:x');
      URL.revokeObjectURL = () => {};
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const user = await open('/account/security');
      await click(user, 'Set up');
      expect(await screen.findByRole('img', { name: /QR code/ })).toBeTruthy();
      expect(screen.getByText(secret)).toBeTruthy();
      await user.type(screen.getByLabelText('Code from your authenticator app'), '123456{Enter}');
      const dialog = within(await screen.findByRole('dialog', { name: 'Recovery codes' }));
      expect(dialog.getAllByRole('listitem').map((one) => one.textContent)).toEqual(codes);
      expect(document.body.innerHTML).not.toContain(secret);
      await click(user, 'Copy');
      expect(await navigator.clipboard.readText()).toBe(codes.join('\n'));
      await click(user, 'Download as a text file');
      expect(await files[0]!.text()).toBe(`${codes.join('\n')}\n`);
      await click(user, 'I have saved it');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(everything()).not.toContain('recovery-1');
    });

    test('one that is already there is not written over, and a double press sends once', async () => {
      none();
      refuse('post /heimdall/v1/me/totp', 409, 'version_conflict', { state: 'confirmed' });
      const user = await open('/account/security');
      await user.dblClick(await screen.findByRole('button', { name: 'Set up' }));
      expect(await screen.findByText(/changed in the meantime/)).toBeTruthy();
      expect(sentTo('post /heimdall/v1/me/totp')).toHaveLength(1);
    });

    test('removing it may take a code instead of a new sign-in', async () => {
      none();
      again('delete /heimdall/v1/me/totp');
      const user = await open('/account/security', { has_totp: true });
      await click(user, 'Remove the authenticator');
      await agree(user, 'Remove the authenticator');
      await user.type(await screen.findByLabelText(/Or a code/), '654321{Enter}');
      await waitFor(() => expect(sentTo('delete /heimdall/v1/me/totp')).toHaveLength(2));
      expect(sentTo('delete /heimdall/v1/me/totp')[1]!.body).toEqual({ code: '654321' });
    });
  });
});

describe('sessions', () => {
  test('marks this one, ends another, and shows what a browser calls itself as text', async () => {
    on('get /heimdall/v1/me/sessions', 200, {
      sessions: [
        { id: 'ses_1', client: { name: 'Portal' }, ua: 'Mine', current: true },
        { id: 'ses_2', client: { name: MARKUP }, ua: MARKUP, current: false },
      ],
    });
    on('delete /heimdall/v1/me/sessions/ses_2', 204);
    on('delete /heimdall/v1/me/sessions', 204);
    const user = await open('/account/sessions');
    expect(await screen.findByText('Portal, this session')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    await accessible();
    await click(user, 'End this session');
    await agree(user, 'End this session');
    await waitFor(() => expect(sentTo('delete /heimdall/v1/me/sessions/ses_2')).toHaveLength(1));
    await click(user, 'End all other sessions');
    await agree(user, 'End all other sessions');
    await waitFor(() => expect(sentTo('delete /heimdall/v1/me/sessions')).toHaveLength(1));
  });
});

describe('what a new key may do', () => {
  const made = () =>
    on('post /heimdall/v1/me/keys', 201, { id: 'key_2', secret: 'odk_key_abcdefgh' });
  const listed = (keys: unknown[] = []) => on('get /heimdall/v1/me/keys', 200, { keys });
  const box = (name: string) => screen.getByRole('checkbox', { name });
  const nameIt = async (user: Awaited<ReturnType<typeof open>>) =>
    user.type(await screen.findByLabelText('Name of the key'), 'script');

  test('model calls are on by themselves; the others are sent only when chosen', async () => {
    listed();
    made();
    const user = await open('/account/keys');
    await nameIt(user);
    expect(box('Call models').getAttribute('aria-checked')).toBe('true');
    expect(box('Use your own data').getAttribute('aria-checked')).toBe('false');
    const records = box('Send records of calls');
    const about = records.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(about)?.textContent).toContain('it can read nothing');
    await user.click(records);
    await accessible();
    await click(user, 'Make the key');
    await waitFor(() => expect(sentTo('post /heimdall/v1/me/keys')).toHaveLength(1));
    expect(sentTo('post /heimdall/v1/me/keys')[0]?.body).toEqual({
      name: 'script',
      scopes: ['huginn.call', 'saga.ingest'],
    });
  });

  test('the example of a model call shows only for a key that may call models', async () => {
    listed();
    const user = await open('/account/keys');
    await nameIt(user);
    expect(screen.getByText(/\/huginn\/v1\/models/)).toBeTruthy();
    await user.click(box('Call models'));
    expect(screen.queryByText(/\/huginn\/v1\/models/)).toBeNull();
  });

  test('with nothing chosen no key is made, and it is said', async () => {
    listed();
    made();
    const user = await open('/account/keys');
    await nameIt(user);
    await user.click(box('Call models'));
    await click(user, 'Make the key');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Choose at least one thing the key may do.',
    );
    expect(sentTo('post /heimdall/v1/me/keys')).toEqual([]);
    await user.click(box('Use your own data'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a right that the server refuses is said in plain words', async () => {
    listed();
    on('post /heimdall/v1/me/keys', 400, {
      error: { code: 'invalid_request', message: 'x', details: { field: 'scopes' } },
    });
    const user = await open('/account/keys');
    await nameIt(user);
    await click(user, 'Make the key');
    expect((await screen.findByRole('alert')).textContent).toContain('does not allow one of these');
  });

  test('the list says what each key may do, also a key without a list', async () => {
    listed([
      { id: 'key_1', name: 'old', hint: 'aaaa' },
      { id: 'key_2', name: 'new', hint: 'bbbb', scopes: ['muninn.user', 'x.other'] },
    ]);
    await open('/account/keys');
    const row = async (name: string) =>
      (await screen.findByText(name)).closest('tr')?.textContent ?? '';
    expect(await row('old')).toContain('Call models');
    expect(await row('new')).toContain('Use your own data');
    expect(await row('new')).toContain('x.other');
    expect(await row('new')).not.toContain('Call models');
  });

  test('a key that reads the policy or the skills is shown with its words, and neither is offered', async () => {
    listed([
      { id: 'key_1', name: 'reader', hint: 'aaaa', scopes: ['forseti.effective', 'brokkr.index'] },
    ]);
    const user = await open('/account/keys');
    const row = (await screen.findByText('reader')).closest('tr')?.textContent ?? '';
    expect(row).toContain('Read the policy that holds for you');
    expect(row).toContain('See the skills that are shared with you');
    expect(row).not.toMatch(/forseti|brokkr/);
    await nameIt(user);
    expect(screen.queryByRole('checkbox', { name: /policy|skills/ })).toBeNull();
    expect(box('Call models')).toBeTruthy();
  });

  test('switched off, no choice is shown', async () => {
    listed();
    on('post /heimdall/v1/me/keys', 403, {
      error: { code: 'forbidden', message: 'x', details: { reason: 'user_keys_off' } },
    });
    const user = await open('/account/keys');
    await nameIt(user);
    await click(user, 'Make the key');
    expect(await screen.findByText(/New keys are switched off/)).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('keys', () => {
  const secret = 'odk_key_abcdefgh';
  const list = () =>
    on('get /heimdall/v1/me/keys', 200, { keys: [{ id: 'key_1', name: MARKUP, hint: 'wxyz' }] });

  test('Key_ShownOnce', async () => {
    list();
    on('post /heimdall/v1/me/keys', 201, { id: 'key_2', secret });
    const user = await open('/account/keys');
    expect(await screen.findByText(MARKUP)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    await accessible();
    await user.type(screen.getByLabelText('Name of the key'), 'script');
    await user.dblClick(screen.getByRole('button', { name: 'Make the key' }));
    expect(await screen.findByText(secret)).toBeTruthy();
    expect(sentTo('post /heimdall/v1/me/keys')).toEqual([
      { route: 'post /heimdall/v1/me/keys', body: { name: 'script' } },
    ]);
    await click(user, 'Copy');
    expect(await navigator.clipboard.readText()).toBe(secret);
    await click(user, 'I have saved it');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(everything()).not.toContain(secret);
  });

  // The end of the chosen day where the person is. In UTC it is that day, the day before or the day after.
  test.each([
    ['Asia/Tokyo', '2100-12-24T14:59:59Z'],
    ['Europe/Amsterdam', '2100-12-24T22:59:59Z'],
    ['America/Los_Angeles', '2100-12-25T07:59:59Z'],
  ])('a key until 24 December is listed so in %s', async (zone, end) => {
    vi.stubEnv('TZ', zone);
    try {
      list();
      on('post /heimdall/v1/me/keys', 201, { id: 'key_2', secret });
      const user = await open('/account/keys');
      await user.type(await screen.findByLabelText('Name of the key'), 'script');
      await user.type(
        screen.getByRole('textbox', { name: 'Expires on (optional)' }),
        '24 December 2100',
      );
      on('get /heimdall/v1/me/keys', 200, { keys: [{ id: 'key_2', name: 'x', expires_at: end }] });
      await click(user, 'Make the key');
      await screen.findByText(secret);
      expect(sentTo('post /heimdall/v1/me/keys')[0]!.body).toEqual({
        name: 'script',
        expires_at: end,
      });
      await click(user, 'I have saved it');
      expect(await screen.findByText('24 December 2100')).toBeTruthy();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test('a day that is none makes no key, for it would work without an end', async () => {
    list();
    on('post /heimdall/v1/me/keys', 201, { id: 'key_2', secret });
    const user = await open('/account/keys');
    await user.type(await screen.findByLabelText('Name of the key'), 'script');
    await user.type(
      screen.getByRole('textbox', { name: 'Expires on (optional)' }),
      '31 February 2100',
    );
    await click(user, 'Make the key');
    expect(await screen.findByText(/There is no such day/)).toBeTruthy();
    expect(sentTo('post /heimdall/v1/me/keys')).toEqual([]);
  });

  test('the limit is said in plain words, and a revoke asks first', async () => {
    list();
    refuse('post /heimdall/v1/me/keys', 400, 'invalid_request', { field: 'keys', limit: '10' });
    on('delete /heimdall/v1/me/keys/key_1', 204);
    const user = await open('/account/keys');
    await user.type(await screen.findByLabelText('Name of the key'), 'script{Enter}');
    expect(await screen.findByText(/You have 10 keys/)).toBeTruthy();
    await click(user, 'Revoke this key');
    await agree(user, 'Revoke this key');
    await waitFor(() => expect(sentTo('delete /heimdall/v1/me/keys/key_1')).toHaveLength(1));
  });

  test('with keys of users off the old keys are still listed and removed, and no new one made', async () => {
    list();
    refuse('post /heimdall/v1/me/keys', 403, 'forbidden', { reason: 'user_keys_off' });
    on('delete /heimdall/v1/me/keys/key_1', 204);
    const user = await open('/account/keys');
    await user.type(await screen.findByLabelText('Name of the key'), 'script{Enter}');
    expect(await screen.findByText(/switched off by the administrator/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Make the key' })).toBeNull();
    expect(screen.getByText(MARKUP)).toBeTruthy();
    await click(user, 'Revoke this key');
    await agree(user, 'Revoke this key');
    await waitFor(() => expect(sentTo('delete /heimdall/v1/me/keys/key_1')).toHaveLength(1));
    app.settings({ show_keys: false });
    await open('/account/keys');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});

describe('my data', () => {
  test('saves the account as a file', async () => {
    on('get /heimdall/v1/me/export', 200, { user: {} });
    const names: string[] = [];
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const user = await open('/account/data');
    await click(user, 'Download my account');
    await waitFor(() => expect(names).toEqual(['account-export.json']));
    await accessible();
  });

  test('Delete_AsksPasswordAndAddress', async () => {
    on('delete /heimdall/v1/me', 204);
    on('post /heimdall/revoke', 200);
    const user = await open('/account/data');
    await click(user, 'Delete my account');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('your keys')).toBeTruthy();
    expect(dialog.getByText('every file and note you keep here')).toBeTruthy();
    const confirm = dialog.getByRole('button', { name: 'Delete for good' });
    const address = dialog.getByLabelText('Type ada@example.test to confirm');
    await user.type(address, 'ada@example.tes');
    expect(confirm).toHaveProperty('disabled', true);
    await user.type(address, 't{Enter}');
    // Without the password nothing is sent.
    expect(sentTo('delete /heimdall/v1/me')).toEqual([]);
    await user.type(dialog.getByLabelText('Password'), 'hunter2-long{Enter}');
    await waitFor(() => expect(app.went.at(-1)).toContain('/heimdall/logout'));
    expect(sentTo('delete /heimdall/v1/me')).toEqual([
      { route: 'delete /heimdall/v1/me', body: { password: 'hunter2-long' } },
    ]);
    expect(window.sessionStorage.getItem('odin.portal.refresh')).toBeNull();
    expect(everything()).not.toContain('hunter2');
  });

  test('Cancel asks before what was typed is thrown away', async () => {
    const user = await open('/account/data');
    await click(user, 'Delete my account');
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText('Password'), 'hunter2');
    await click(user, 'Cancel');
    expect(dialog.getByRole('alert').textContent).toContain('What you typed is not saved.');
    await click(user, 'Close without saving');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('without a password a new sign-in comes, and the dialog comes back with it', async () => {
    again('delete /heimdall/v1/me');
    const user = await open('/account/data', { has_password: false });
    await click(user, 'Delete my account');
    await user.type(await screen.findByLabelText(/to confirm/), 'ada@example.test{Enter}');
    await click(user, 'Sign in again');
    await waitFor(() => expect(app.went).toHaveLength(1));
    await open('/account/data', { has_password: false });
    expect(await screen.findByLabelText(/to confirm/)).toHaveProperty('value', 'ada@example.test');
  });

  test('the owner is told why they stay', async () => {
    refuse('delete /heimdall/v1/me', 403, 'forbidden', { reason: 'owner' });
    const user = await open('/account/data', { has_password: false });
    await click(user, 'Delete my account');
    await user.type(await screen.findByLabelText(/to confirm/), 'ada@example.test{Enter}');
    expect(await screen.findByText(/owner of this installation/)).toBeTruthy();
    expect(app.went).toEqual([]);
  });
});

test('in the frame of another page nothing is shown and nothing is asked about the person', async () => {
  vi.stubGlobal('top', {});
  keepSession();
  await app.open('/account/data');
  expect(await screen.findByText('Open this page in its own window')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(app.asked).not.toContain('/heimdall/token');
});
