// @vitest-environment jsdom
// Home, and security as one page: a judgement, lines with one button, forms on request.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, test } from 'vitest';

import { portal } from './mocks/app';
import { at, keepSession } from './mocks/fake';

const app = portal();

const answer = (path: string, body: JsonBodyType) =>
  app.server.use(http.get(at(path), () => HttpResponse.json(body)));

async function open(path: string, me: object = {}) {
  app.answers.me = () =>
    HttpResponse.json({
      id: 'usr_1',
      email: 'ada@example.test',
      display_name: 'Ada',
      has_password: true,
      has_totp: false,
      ...me,
    });
  keepSession();
  await app.open(path);
  await screen.findByRole('heading', { level: 1 });
  return userEvent.setup();
}

async function accessible() {
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((one) => `${one.id}: ${one.help}`)).toEqual([]);
}

const main = () => within(screen.getByRole('navigation', { name: 'Main' }));

describe('home', () => {
  test('greets, judges and lists the devices; the places are Home, My files, My account and Security', async () => {
    answer('/heimdall/v1/me/sessions', {
      sessions: [{ id: 'ses_1', client: { name: 'Portal' }, ua: 'Firefox', current: true }],
    });
    await open('/');
    expect(window.location.pathname).toBe('/');
    await screen.findByRole('heading', {
      level: 1,
      name: /^Good (morning|afternoon|evening), Ada$/,
    });
    await screen.findByText('You have one way back into your account');
    await screen.findByText('Firefox');
    expect(main().getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    const names = main()
      .getAllByRole('link')
      .map((one) => one.textContent);
    expect(names).toEqual(['Home', 'My files', 'My account', 'Security']);
    await accessible();
  });

  test('every page of the account has a chosen place in the header', async () => {
    for (const [path, place] of [
      ['/account', 'My account'],
      ['/account/keys', 'My account'],
      ['/usage', 'My account'],
      ['/access', 'My account'],
      ['/account/security', 'Security'],
    ] as const) {
      await open(path);
      const chosen = main()
        .getAllByRole('link')
        .filter((one) => one.getAttribute('aria-current') === 'page');
      expect(chosen.map((one) => one.textContent)).toEqual([place]);
    }
  });
});

describe('security', () => {
  test('says that all is well only when it could look', async () => {
    app.server.use(
      http.get(at('/heimdall/v1/me/sessions'), () => new HttpResponse(null, { status: 503 })),
    );
    answer('/heimdall/v1/me/passkeys', {
      passkeys: [
        { id: 'pk_1', name: 'Phone' },
        { id: 'pk_2', name: 'Key' },
      ],
    });
    await open('/account/security', { has_password: false });
    await screen.findByText('Phone');
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('Your account is in good order')).toBeNull();
  });

  test('forms open on request', async () => {
    const user = await open('/account/security');
    const change = await screen.findByRole('button', { name: 'Change password' });
    expect(screen.queryByLabelText('Current password')).toBeNull();
    expect(screen.queryByLabelText('Name of the new passkey')).toBeNull();
    await user.click(change);
    screen.getByLabelText('Current password');
    await accessible();
  });

  test('while the password form is open its button is the one main one', async () => {
    answer('/heimdall/v1/me/passkeys', { passkeys: [{ id: 'pk_1', name: 'Phone' }] });
    const user = await open('/account/security');
    await screen.findByRole('link', { name: 'Add a second step' });
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(screen.queryByRole('link', { name: 'Add a second step' })).toBeNull();
    const mains = [...document.querySelectorAll('[data-main]')].map((one) => one.textContent);
    expect(mains).toEqual(['Save the password']);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    screen.getByRole('link', { name: 'Add a second step' });
  });

  test('a password alone is judged, and devices and the account are on the same page', async () => {
    answer('/heimdall/v1/me/passkeys', { passkeys: [{ id: 'pk_1', name: 'Phone' }] });
    await open('/account/security');
    await screen.findByText('Your password alone is enough to sign in');
    screen.getByRole('heading', { level: 2, name: 'Where you are signed in' });
    screen.getByRole('button', { name: 'Download my account' });
    await screen.findByRole('button', { name: 'Delete my account' });
  });

  test('the old addresses of sessions and data lead here', async () => {
    await open('/account/sessions');
    expect(window.location.pathname).toBe('/account/security');
    await open('/account/data');
    expect(window.location.pathname).toBe('/account/security');
  });

  test('three groups, one line for each thing, with its facts and a short button', async () => {
    const now = new Date().toISOString();
    answer('/heimdall/v1/me/passkeys', {
      passkeys: [{ id: 'pk_1', name: 'This phone', created_at: now, last_used_at: now }],
    });
    answer('/heimdall/v1/me/sessions', {
      sessions: [{ id: 'ses_1', client: { name: 'Portal' }, ua: 'Firefox', current: true }],
    });
    await open('/account/security');
    await screen.findByText('Passkey, added today, used today');
    screen.getByText('Portal, this session');
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 }).map((one) => one.textContent)).toEqual([
      'Your password alone is enough to sign in',
      'How you sign in',
      'Where you are signed in',
      'Your account',
    ]);
    expect(screen.getByRole('button', { name: 'Remove the passkey' }).textContent).toBe('Remove');
    expect(screen.getByRole('button', { name: 'Change password' }).textContent).toBe('Change');
    expect(screen.getByRole('button', { name: 'Delete my account' }).textContent).toBe('Delete');
  });

  test('the menu is named by the person', async () => {
    await open('/account/security');
    await screen.findByRole('button', { name: 'Ada' });
    expect(screen.queryByRole('button', { name: 'My account' })).toBeNull();
  });
});
