// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { HttpResponse } from 'msw';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { portal } from './mocks/app';
import { keepSession } from './mocks/fake';
import { heimdall, json, none, REDIRECT, refusal, transaction, type Route } from './mocks/signin';
import { safeRedirect } from './pages/signin/transaction';

const app = portal();
const mock = (routes: Record<string, Route> = {}) => heimdall(app.server, routes);

const GET = 'GET /signin/transaction/txn_1';
const FINISH = 'POST /signin/finish';
const PASSWORD = 'correct horse battery';
const txn = (over: Record<string, unknown> = {}) => ({ [GET]: json(transaction(over)) });
const ways = (over: Record<string, unknown>) => ({
  ways: { password: false, email_code: false, passkey: false, providers: [], ...over },
});

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const left = () => waitFor(() => expect(app.went).toEqual([REDIRECT]));
const where = () => window.location.pathname + window.location.search;

const confirmAddress = async () =>
  userEvent.setup().click(await screen.findByRole('button', { name: 'Confirm' }));

async function signIn(email = 'a@example.com', password = PASSWORD) {
  const user = userEvent.setup();
  await user.type(field('Email'), email);
  await user.click(button('Continue'));
  await user.type(await screen.findByLabelText('Password'), password);
  await user.click(button('Sign in'));
  return user;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'credentials');
  document.head.querySelectorAll('meta[name="referrer"]').forEach((one) => one.remove());
  app.server.events.removeAllListeners();
});

describe('per state, the right page', () => {
  test.each([
    ['first_factor', '/signin', 'Sign in to Odin'],
    ['second_factor', '/signin/second', 'One more step'],
    ['new_password', '/signin/new-password', 'Choose your own password'],
    ['verify_email', '/verify', 'Look in your mail'],
    ['consent', '/consent', 'Give access to your account?'],
  ])('%s', async (state, path, name) => {
    for (const start of ['/signin', '/consent']) {
      const server = mock(txn({ state }));
      await app.open(`${start}?txn=txn_1`);
      await heading(name);
      await waitFor(() => expect(where()).toBe(`${path}?txn=txn_1`));
      expect(server.order()).toEqual([GET]);
    }
  });

  test('ready has no page: finish, then away', async () => {
    const server = mock(txn({ state: 'ready' }));
    await app.open('/signin?txn=txn_1');
    await left();
    expect(server.order()).toEqual([GET, FINISH]);
    expect(server.calls[1]!.body).toEqual({ transaction: 'txn_1' });
  });

  test('410 is the page of an expired sign-in', async () => {
    mock({ [GET]: refusal(410, 'transaction_expired') });
    await app.open('/signin?txn=txn_1');
    await heading('You are not signed in');
    expect(screen.getByText('This sign-in has expired.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start again' }).getAttribute('href')).toBe('/');
  });

  test.each([
    '/signin',
    '/signin/second',
    '/signin/new-password',
    '/consent',
    '/register',
    '/verify',
  ])('%s without a transaction goes to /', async (path) => {
    const server = mock();
    await app.open(path);
    await waitFor(() => expect(app.went[0]).toContain('/heimdall/authorize'));
    expect(server.calls).toEqual([]);
  });

  test('a transaction id that is not one is never put into a path', async () => {
    const server = mock();
    await app.open('/signin?txn=..%2F..%2Fme');
    await waitFor(() => expect(app.went[0]).toContain('/heimdall/authorize'));
    expect(server.calls).toEqual([]);
    expect(app.asked.filter((one) => one.startsWith('/heimdall'))).toEqual([]);
  });

  test('a call that does not fit asks where the transaction is', async () => {
    const server = mock();
    server.table['POST /signin/password'] = () => {
      server.table[GET] = json(transaction({ state: 'second_factor' }));
      return refusal(409, 'version_conflict', { state: 'second_factor' })();
    };
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    await heading('One more step');
    expect(server.order()).toEqual([GET, 'POST /signin/password', GET]);
  });
});

describe('a password that somebody else set', () => {
  const NEW = 'POST /signin/new-password';
  const asked = 'Choose your own password';
  const own = 'a password of my own';
  const save = async (secret: string) => {
    const user = userEvent.setup();
    if (secret) await user.type(await screen.findByLabelText('New password'), secret);
    await user.click(button('Save the password'));
  };

  test('after the password and a second factor a new one is chosen, then away', async () => {
    const server = mock({
      'POST /signin/password': json(transaction({ state: 'second_factor' })),
      'POST /signin/totp': json(transaction({ state: 'new_password' })),
      [NEW]: json(transaction({ state: 'ready' })),
    });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    const user = await signIn();
    await heading('One more step');
    await user.type(field('Code from your authenticator app'), '123456{Enter}');
    await heading(asked);
    expect(
      screen.getByText('This password was set by somebody else. Choose your own to go on.'),
    ).toBeTruthy();
    await save(own);
    await left();
    expect(server.order()).toEqual([
      GET,
      'POST /signin/password',
      'POST /signin/totp',
      NEW,
      FINISH,
    ]);
    expect(server.calls[3]!.body).toEqual({ transaction: 'txn_1', password: own });
    const kept = JSON.stringify({ ...window.sessionStorage, ...window.localStorage });
    expect(kept).not.toContain(own);
  });

  test('a load in the middle asks for it again, and the next state has its page', async () => {
    const server = mock({
      ...txn({ state: 'new_password' }),
      [NEW]: json(transaction({ state: 'consent' })),
    });
    await app.open('/signin/new-password?txn=txn_1');
    await heading(asked);
    await save(own);
    await heading('Give access to your account?');
    expect(server.order()).toEqual([GET, NEW]);
  });

  test.each([
    // Four signs of two parts each: Heimdall counts four, and JavaScript eight.
    ['too short', '😀😀😀😀', { min: 5, max: 200 }, 'The password must have 5 to 200 characters.'],
    ['the one that was given', own, { min: 10, max: 200 }, /Choose another one than the password/],
    [
      'too short, without the numbers',
      'short',
      {},
      /It is too short or too long, or it is the one/,
    ],
    ['the one that was given, without the numbers', own, {}, /or it is the one you were given/],
    // The reason counts more than what the page would conclude from the length.
    [
      'the reason says the same one',
      'short',
      { reason: 'same_password', min: 10, max: 200 },
      /Choose another one than the password/,
    ],
    [
      'the reason says the rules',
      own,
      { reason: 'password_rules', min: 10, max: 200 },
      'The password must have 10 to 200 characters.',
    ],
    [
      'the rules, without the numbers',
      own,
      { reason: 'password_rules' },
      'The password is too short or too long.',
    ],
    ['a reason that is not known', own, { reason: 'later' }, /It is too short or too long, or/],
  ])('refused at the field: %s', async (_, secret, numbers, words) => {
    mock({
      ...txn({ state: 'new_password' }),
      [NEW]: refusal(400, 'invalid_request', { field: 'password', ...numbers }),
    });
    await app.open('/signin/new-password?txn=txn_1');
    await heading(asked);
    await save(secret);
    expect(await screen.findByText(words)).toBeTruthy();
    const input = field('New password');
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.value).toBe('');
  });

  test('an empty field and a refusal of something else are not sent on or hidden', async () => {
    const server = mock({
      ...txn({ state: 'new_password' }),
      [NEW]: refusal(400, 'invalid_request', { field: 'transaction' }),
    });
    await app.open('/signin/new-password?txn=txn_1');
    await heading(asked);
    await save('');
    expect(server.count(NEW)).toBe(0);
    await save(own);
    expect((await screen.findByRole('alert')).textContent).toContain('Something in what was sent');
  });

  test('chosen in another window: the way back to the beginning', async () => {
    mock({ ...txn({ state: 'new_password' }), [NEW]: refusal(410, 'transaction_expired') });
    await app.open('/signin/new-password?txn=txn_1');
    await heading(asked);
    await save(own);
    await heading('You are not signed in');
    expect(screen.getByRole('link', { name: 'Start again' }).getAttribute('href')).toBe('/');
  });

  test('a transaction in another state shows the page of that state', async () => {
    const server = mock(txn({ state: 'new_password' }));
    server.table[NEW] = () => {
      server.table[GET] = json(transaction({ state: 'verify_email' }));
      return refusal(409, 'version_conflict', { state: 'verify_email' })();
    };
    await app.open('/signin/new-password?txn=txn_1');
    await heading(asked);
    await save(own);
    await heading('Look in your mail');
  });
});

describe('a state that these pages do not know', () => {
  const words = /^This page does not know the next step/;

  test('has its own sentence after a load, and can be asked for again', async () => {
    const server = mock(txn({ state: 'later' }));
    await app.open('/signin?txn=txn_1');
    expect(await screen.findByText(words)).toBeTruthy();
    server.table[GET] = json(transaction());
    await userEvent.setup().click(button('Try again'));
    await heading('Sign in to Odin');
  });

  test('has it after a step too, and the form of that step is gone', async () => {
    mock({ 'POST /signin/password': json(transaction({ state: 'later' })) });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });
});

/** A browser with a passkey: what get() is asked, and the credential it gives. */
function browser(conditional: boolean) {
  const asked: CredentialRequestOptions[] = [];
  const bytes = (text: string) => new TextEncoder().encode(text).buffer;
  class Key {
    id = 'cred';
    type = 'public-key';
    rawId = bytes('raw');
    response = {
      clientDataJSON: bytes('client'),
      authenticatorData: bytes('auth'),
      signature: bytes('sig'),
      userHandle: null,
    };
    static isConditionalMediationAvailable = () => Promise.resolve(conditional);
  }
  vi.stubGlobal('PublicKeyCredential', Key);
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      get: (options: CredentialRequestOptions) => {
        asked.push(options);
        return Promise.resolve(new Key());
      },
    },
  });
  return asked;
}

describe('each way, the requests in order', () => {
  test('password', async () => {
    const server = mock({ 'POST /signin/password': json(transaction({ state: 'ready' })) });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    await left();
    expect(server.order()).toEqual([GET, 'POST /signin/password', FINISH]);
    expect(server.calls[1]!.body).toEqual({
      transaction: 'txn_1',
      email: 'a@example.com',
      password: PASSWORD,
    });
  });

  test.each(['123456', '123456789', '1234567a'])(
    'a code that is not eight digits is not sent: %s',
    async (typed) => {
      const server = mock({
        ...txn(ways({ email_code: true })),
        'POST /signin/email-code/send': none,
        // Mocked, so that a request that goes out is counted.
        'POST /signin/email-code/verify': json(transaction({ state: 'ready' })),
      });
      await app.open('/signin?txn=txn_1');
      await heading('Sign in to Odin');
      const user = userEvent.setup();
      await user.type(field('Email'), 'a@example.com');
      await user.click(button('Continue'));
      const code = await screen.findByLabelText<HTMLInputElement>('Code from the mail');
      expect(screen.getByText('Eight digits.')).toBeTruthy();
      await user.type(code, typed);
      await user.click(button('Continue'));
      await screen.findByText('Enter the eight digits from the mail.');
      // A request would be on its way by now: the answer of a later one is waited for.
      await user.click(button('Mail me a new code'));
      await waitFor(() => expect(server.count('POST /signin/email-code/send')).toBe(2));
      expect(server.count('POST /signin/email-code/verify')).toBe(0);
    },
  );

  test.each([true, false])('email code, with password %s', async (password) => {
    const server = mock({
      ...txn(ways({ password, email_code: true })),
      'POST /signin/email-code/send': none,
      'POST /signin/email-code/verify': json(transaction({ state: 'ready' })),
    });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    const user = userEvent.setup();
    await user.type(field('Email'), 'a@example.com');
    await user.click(button('Continue'));
    if (password) await user.click(await screen.findByRole('button', { name: 'Mail me a code' }));
    const code = await screen.findByLabelText<HTMLInputElement>('Code from the mail');
    expect([code.autocomplete, code.inputMode]).toEqual(['one-time-code', 'numeric']);
    await user.type(code, '1234 5678');
    await user.click(button('Continue'));
    await left();
    expect(server.order()).toEqual([
      GET,
      'POST /signin/email-code/send',
      'POST /signin/email-code/verify',
      FINISH,
    ]);
    expect(server.calls[1]!.body).toEqual({
      transaction: 'txn_1',
      email: 'a@example.com',
      locale: 'en',
    });
    expect(server.calls[2]!.body).toEqual({ transaction: 'txn_1', code: '12345678' });
  });

  const passkeyRoutes = {
    ...txn(ways({ passkey: true, password: true })),
    'POST /signin/passkey/options': json({ publicKey: { challenge: 'Y2g', rpId: 'localhost' } }),
    'POST /signin/passkey/verify': json(transaction({ state: 'ready' })),
  };
  const passkeyOrder = [GET, 'POST /signin/passkey/options', 'POST /signin/passkey/verify', FINISH];

  test('passkey by its button', async () => {
    const asked = browser(false);
    const server = mock(passkeyRoutes);
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await userEvent.setup().click(button('Use a passkey'));
    await left();
    expect(server.order()).toEqual(passkeyOrder);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.publicKey?.userVerification).toBe('required');
    expect(server.calls[2]!.body).toMatchObject({
      transaction: 'txn_1',
      credential: { id: 'cred', rawId: 'cmF3', response: { signature: 'c2ln' } },
    });
  });

  test('passkey by the autofill, once', async () => {
    const asked = browser(true);
    const server = mock(passkeyRoutes);
    await app.open('/signin?txn=txn_1');
    await left();
    expect(server.order()).toEqual(passkeyOrder);
    expect(asked.map((one) => one.mediation)).toEqual(['conditional']);
  });

  test('the answer of the passkey is sent as the browser writes it', async () => {
    const server = mock(passkeyRoutes);
    browser(false);
    const written = { id: 'cred', type: 'public-key', response: { signature: 'own' } };
    Object.assign(window.PublicKeyCredential.prototype, { toJSON: () => written });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await userEvent.setup().click(button('Use a passkey'));
    await left();
    expect(server.calls[2]!.body).toMatchObject({ credential: written });
  });

  test('no passkey button in a browser without passkeys', async () => {
    mock(passkeyRoutes);
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    expect(screen.queryByRole('button', { name: 'Use a passkey' })).toBeNull();
  });

  test('outside providers are plain links', async () => {
    mock(
      txn(
        ways({
          providers: [
            { id: 'idp_1', name: 'Google', kind: 'google' },
            { id: '../x?', name: 'Bad', kind: 'oidc' },
          ],
        }),
      ),
    );
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    const link = screen.getByRole('link', { name: 'Continue with Google' });
    expect(link.getAttribute('href')).toBe('/heimdall/v1/signin/sso/idp_1?txn=txn_1');
    expect(screen.queryByRole('link', { name: 'Continue with Bad' })).toBeNull();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mail me a code' })).toBeNull();
  });

  test.each(['app', 'recovery'])('time-based code: %s', async (kind) => {
    const server = mock({
      ...txn({ state: 'second_factor' }),
      'POST /signin/totp': json(transaction({ state: 'ready' })),
    });
    await app.open('/signin/second?txn=txn_1');
    await heading('One more step');
    const user = userEvent.setup();
    const label = kind === 'app' ? 'Code from your authenticator app' : 'Recovery code';
    if (kind === 'recovery') await user.click(button('Use a recovery code'));
    expect(field(label).inputMode).toBe(kind === 'app' ? 'numeric' : '');
    await user.type(field(label), '123456');
    await user.click(button('Continue'));
    await left();
    expect(server.order()).toEqual([GET, 'POST /signin/totp', FINISH]);
  });

  test('register, then "we sent you a mail"', async () => {
    const server = mock({ 'POST /register': json(transaction({ state: 'verify_email' })) });
    await app.open('/register?txn=txn_1&invite=inv-secret&email=a%40example.com');
    await heading('Create your account');
    expect(field('Email').readOnly).toBe(true);
    await fill();
    await heading('Look in your mail');
    expect(screen.getByText(/We sent you a mail/)).toBeTruthy();
    expect(server.order()).toEqual([GET, 'POST /register']);
    expect(server.calls[1]!.body).toEqual({
      transaction: 'txn_1',
      email: 'a@example.com',
      password: PASSWORD,
      display_name: 'Ada',
      locale: 'en',
      invite: 'inv-secret',
    });
  });

  test('register: the terms, the length rule, closed', async () => {
    app.settings({ terms_url: '/terms' });
    const server = mock({
      'POST /register': refusal(400, 'invalid_request', { field: 'password', min: 10, max: 200 }),
    });
    await app.open('/register?txn=txn_1');
    await heading('Create your account');
    const user = await fill('a@example.com');
    expect(await screen.findByText('Accept the terms to continue.')).toBeTruthy();
    expect(server.count('POST /register')).toBe(0);
    await user.click(screen.getByRole('checkbox'));
    await user.type(field('Password'), 'short');
    await user.click(button('Create account'));
    expect(await screen.findByText('The password must have 10 to 200 characters.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field('Password')));

    mock(txn({ registration: 'closed' }));
    await app.open('/register?txn=txn_1');
    await heading('Registration is closed');
    expect(screen.getByText('New accounts are not made here.')).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  test('verify with a token and a transaction', async () => {
    const server = mock({
      ...txn({ state: 'verify_email' }),
      'POST /register/verify': json(transaction({ state: 'ready' })),
    });
    await app.open('/verify?token=tok-secret&txn=txn_1');
    await confirmAddress();
    await left();
    expect(server.order()).toEqual([GET, 'POST /register/verify', FINISH]);
    expect(server.calls[1]!.body).toEqual({ token: 'tok-secret', transaction: 'txn_1' });
  });

  test.each(['/verify?token=tok-secret', '/verify?token=tok-secret&txn=txn_1'])(
    'verify on another device: %s',
    async (path) => {
      const server = mock({
        [GET]: refusal(410, 'transaction_expired'),
        'POST /register/verify': none,
      });
      await app.open(path);
      await confirmAddress();
      await screen.findByText('Your address is confirmed');
      const first = screen.queryByText('The sign-in goes on in the window where you started it.');
      expect(first !== null).toBe(path.includes('txn='));
      expect(server.calls.at(-1)!.body).toEqual({ token: 'tok-secret' });
      expect(server.count('POST /register/verify')).toBe(1);
    },
  );

  test('verify sends the token at the press, not before, and once', async () => {
    const server = mock({ 'POST /register/verify': none });
    await app.open('/verify?token=tok-secret');
    await heading('Confirm your address');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    expect(screen.getByText('If you did not make an account here, close this page.')).toBeTruthy();
    expect(where()).toBe('/verify');
    await new Promise((done) => setTimeout(done, 100));
    expect(server.order()).toEqual([]);
    const press = button('Confirm');
    fireEvent.click(press);
    fireEvent.click(press);
    await screen.findByText('Your address is confirmed');
    expect(server.order()).toEqual(['POST /register/verify']);
  });

  test('a used token', async () => {
    mock({ 'POST /register/verify': refusal(401, 'invalid_grant') });
    await app.open('/verify?token=tok-secret');
    await confirmAddress();
    await screen.findByText('This link or code is wrong, used or expired.');
  });

  test('a link opened without proof asks for the password and offers forgot password', async () => {
    const answers = [refusal(403, 'password_required'), refusal(401, 'invalid_credentials'), none];
    const server = mock({ 'POST /register/verify': () => answers.shift()!() });
    await app.open('/verify?token=tok-secret');
    await confirmAddress();
    await screen.findByText('To confirm, enter the password of this account.');
    expect(screen.getByRole('link', { name: 'Forgot your password?' }).getAttribute('href')).toBe(
      '/forgot',
    );
    const user = userEvent.setup();
    await user.type(field('Password'), 'not the password');
    fireEvent.click(button('Confirm'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The details you entered do not match. Check them and try again.',
    );
    await user.clear(field('Password'));
    await user.type(field('Password'), 'the password of the account');
    fireEvent.click(button('Confirm'));
    await screen.findByText('Your address is confirmed');
    expect(server.calls.at(-1)!.body).toEqual({
      token: 'tok-secret',
      password: 'the password of the account',
    });
  });

  test('forgot', async () => {
    const server = mock({ 'POST /password/forgot': none });
    await app.open('/forgot');
    await heading('Forgot your password?');
    const user = userEvent.setup();
    await user.type(field('Email'), 'a@example.com');
    await user.click(button('Send the mail'));
    await screen.findByText('If that address has an account, a mail is on its way.');
    expect(server.order()).toEqual(['POST /password/forgot']);
    expect(server.calls[0]!.body).toEqual({
      email: 'a@example.com',
      client_id: 'cli_draupnir',
      locale: 'en',
    });
  });

  test('reset', async () => {
    const server = mock({ 'POST /password/reset': none });
    await app.open('/reset?token=tok-secret');
    await heading('Choose a new password');
    const user = userEvent.setup();
    expect(field('New password').autocomplete).toBe('new-password');
    await user.type(field('New password'), PASSWORD);
    await user.click(button('Save the password'));
    await screen.findByText('Your password has been changed');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/');
    expect(server.order()).toEqual(['POST /password/reset']);
    expect(server.calls[0]!.body).toEqual({ token: 'tok-secret', password: PASSWORD });
  });

  test.each([
    ['Allow', true, json(transaction({ state: 'ready' })), [FINISH]],
    ['Refuse', false, json({ redirect_to: REDIRECT }), []],
  ])('consent: %s', async (name, allow, answer, then) => {
    const server = mock({
      ...txn({ state: 'consent', scopes: ['openid', 'email', 'odd:scope'] }),
      'POST /signin/consent': answer,
    });
    await app.open('/consent?txn=txn_1');
    await heading('Give access to your account?');
    expect(screen.getByText('See your email address')).toBeTruthy();
    expect(screen.getByText('odd:scope').closest('li')?.textContent).toBe(
      'Something the application calls: odd:scope' +
        'This page does not know this permission. Refuse unless you know what it is.',
    );
    await userEvent.setup().click(button(name));
    await left();
    expect(server.order()).toEqual([GET, 'POST /signin/consent', ...then]);
    expect(server.calls[1]!.body).toEqual({ transaction: 'txn_1', allow });
  });

  test('signed out', async () => {
    await app.open('/signed-out');
    await heading('You are signed out');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/');
  });
});

/** As the back button does it: the address changes without a load. */
function goTo(path: string) {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

async function fill(address?: string) {
  const user = userEvent.setup();
  if (address) await user.type(field('Email'), address);
  await user.type(field('Display name'), 'Ada');
  await user.type(field('Password'), PASSWORD);
  await user.click(button('Create account'));
  return user;
}

/** Whether any field was on the page at any moment. */
function watchFields() {
  const seen = { field: false };
  const look = new MutationObserver(() => {
    seen.field ||= document.querySelector('input') !== null;
  });
  look.observe(document.body, { subtree: true, childList: true });
  return { seen, stop: () => look.disconnect() };
}

describe('a transaction that is not of the OpenID Connect flow', () => {
  test.each([
    '/signin?txn=txn_1',
    '/signin/second?txn=txn_1',
    '/register?txn=txn_1&invite=inv-secret',
    '/consent?txn=txn_1',
    '/verify?txn=txn_1',
    '/verify?token=tok-secret&txn=txn_1',
  ])('refused before a field and before anything is sent: %s', async (path) => {
    for (const mode of ['direct', undefined, 'OIDC']) {
      for (const state of ['first_factor', 'ready']) {
        browser(true);
        const server = mock(txn({ mode, state, ...ways({ password: true, passkey: true }) }));
        const watch = watchFields();
        await app.open(path);
        if (path.includes('token=')) await confirmAddress();
        await heading('You are not signed in');
        watch.stop();
        expect(screen.getByText('This sign-in has expired.')).toBeTruthy();
        expect(watch.seen.field).toBe(false);
        expect(server.order()).toEqual([GET]);
      }
    }
  });

  test('a step that answers one is refused too', async () => {
    const server = mock({
      'POST /signin/password': json(transaction({ state: 'ready', mode: 'direct' })),
    });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    await heading('You are not signed in');
    expect(server.count(FINISH)).toBe(0);
  });
});

test('a sign-in for the console names the installation, not the product', async () => {
  mock(txn({ client: { id: 'cli_yggdrasil', name: 'Yggdrasil', redirect_host: 'id.example' } }));
  await app.open('/signin?txn=txn_1');
  await screen.findByText(/^the console of /);
  expect(screen.queryByText('Yggdrasil')).toBeNull();
});

describe('consent to an application', () => {
  const open = async (over: Record<string, unknown> = {}, routes: Record<string, Route> = {}) => {
    const server = mock({ ...txn({ state: 'consent', scopes: ['openid'], ...over }), ...routes });
    await app.open('/consent?txn=txn_1');
    return server;
  };
  const CONSENT = 'POST /signin/consent';

  test('the name is only text, isolated in its direction', async () => {
    const name = '<img src=x>\u202Egro.elgoog';
    await open({ client: { id: 'cli_x', name, redirect_host: 'app.example' } });
    await heading('Give access to your account?');
    expect(document.querySelector('bdi')?.textContent).toBe(name);
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  const named = () => [...document.querySelectorAll('bdi')].map((one) => one.textContent);

  test('a name that looks like a host stands apart from the host it returns to', async () => {
    await open({ client: { id: 'cli_x', name: 'bank.example', redirect_host: 'evil.example' } });
    await heading('Give access to your account?');
    expect(screen.getByText('bank.example').closest('p')?.textContent).toBe(
      'The application named bank.example asks for access to your account.',
    );
    expect(screen.getByText('evil.example').closest('p')?.textContent).toBe(
      'You return to evil.example',
    );
    expect(screen.getByText('evil.example').getAttribute('dir')).toBe('ltr');
  });

  test("an application's own scheme is said too", async () => {
    await open({ client: { id: 'cli_x', name: 'App', redirect_host: 'com.example.app' } });
    await heading('Give access to your account?');
    expect(named()).toEqual(['App', 'com.example.app']);
  });

  test.each([
    ['missing', undefined],
    ['too long', 'a'.repeat(261)],
    ['not plain', 'bank.example\u202E'],
    ['with a space', 'evil.example bank.example'],
    ['not a text', 5],
  ])('a host that is %s: said so, nothing allowed, refusing works', async (_, redirect_host) => {
    const back = 'https://app.example/callback?error=access_denied';
    const server = await open(
      { client: { id: 'cli_x', name: 'App', redirect_host } },
      { [CONSENT]: json({ redirect_to: back }) },
    );
    await heading('Give access to your account?');
    expect(screen.getByRole('alert').textContent).toContain('nothing can be allowed');
    expect(named()).toEqual(['App']);
    const user = userEvent.setup();
    await user.click(button('Allow'));
    expect(server.count(CONSENT)).toBe(0);
    await user.click(button('Refuse'));
    await waitFor(() => expect(app.went).toEqual([back]));
  });

  test('signing in to an application that is not first-party says where it returns to', async () => {
    mock(txn({ client: { id: 'cli_x', name: 'bank.example', redirect_host: 'evil.example' } }));
    await app.open('/signin?txn=txn_1');
    await screen.findByText('evil.example');
    expect(named()).toEqual(['bank.example', 'evil.example']);
    expect(screen.getByText('evil.example').closest('p')?.textContent).toBe(
      'You return to evil.example',
    );
  });

  test('two presses answer once, also while the browser is leaving', async () => {
    let answer: (response: Response) => void = () => {};
    const server = await open(
      {},
      { [CONSENT]: () => new Promise<Response>((done) => (answer = done)) },
    );
    await heading('Give access to your account?');
    const user = userEvent.setup();
    const [allow, refuse] = [button('Allow'), button('Refuse')];
    await user.click(allow);
    await user.click(allow);
    await user.click(refuse);
    answer(HttpResponse.json({ redirect_to: REDIRECT }));
    await left();
    await user.click(allow);
    await user.click(refuse);
    expect(server.count(CONSENT)).toBe(1);
    expect(app.went).toEqual([REDIRECT]);
  });

  test('refusing goes back with access_denied, and nothing stays in the address', async () => {
    const back = 'https://app.example/callback?error=access_denied&state=s';
    await open({}, { [CONSENT]: json({ redirect_to: back }) });
    await heading('Give access to your account?');
    const entries = window.history.length;
    await userEvent.setup().click(button('Refuse'));
    await waitFor(() => expect(app.went).toEqual([back]));
    expect(where()).toBe('/consent?txn=txn_1');
    expect(window.history.length).toBe(entries);
  });

  test.each(['javascript:alert(1)', 'http://evil.example/cb'])(
    'an answer to %s is not followed',
    async (to) => {
      await open({}, { [CONSENT]: json({ redirect_to: to }) });
      await heading('Give access to your account?');
      await userEvent.setup().click(button('Allow'));
      await waitFor(() => expect(where()).toBe('/error?code=internal_error'));
      expect(app.went).toEqual([]);
    },
  );

  test.each([
    ['expired while it is answered', {}, { [CONSENT]: refusal(410, 'transaction_expired') }],
    ['expired when it is opened', { [GET]: refusal(410, 'transaction_expired') }, {}],
  ])('%s', async (name, first, then) => {
    mock({ ...txn({ state: 'consent' }), ...first, ...then });
    await app.open('/consent?txn=txn_1');
    if (name === 'expired while it is answered') {
      await heading('Give access to your account?');
      await userEvent.setup().click(button('Allow'));
    }
    await waitFor(() => expect(where()).toBe('/error?code=transaction_expired'));
    expect(app.went).toEqual([]);
  });

  test('an unknown transaction offers nothing to allow', async () => {
    mock({ [GET]: refusal(404, 'not_found') });
    await app.open('/consent?txn=txn_1');
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  });
});

describe('what an application may do, in words', () => {
  test('models and files are said, an unknown permission is named with a warning', async () => {
    mock(
      txn({ state: 'consent', scopes: ['openid', 'huginn.call', 'muninn.user', 'muninn.other'] }),
    );
    await app.open('/consent?txn=txn_1');
    await heading('Give access to your account?');
    expect(screen.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      'Know who you are',
      'Use AI models in your name. This counts against your limits.',
      'Read, change and delete every file in your space, also those in the trash',
      'Something the application calls: muninn.otherThis page does not know this permission. Refuse unless you know what it is.',
    ]);
  });
});

describe('what an application may only read', () => {
  test('the policy and the shared skills are said in plain words, and do not stand out', async () => {
    mock(txn({ state: 'consent', scopes: ['forseti.effective', 'brokkr.index', 'muninn.user'] }));
    await app.open('/consent?txn=txn_1');
    await heading('Give access to your account?');
    const [policy, skills, files] = screen.getAllByRole('listitem');
    expect(policy!.textContent).toBe('Read the policy that holds for you');
    expect(skills!.textContent).toBe('See the skills that are shared with you');
    expect([policy, skills, files].map((one) => one!.className.includes('font-semibold'))).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe('where the end of a sign-in may lead', () => {
  test.each([
    'https://app.example/cb?code=1',
    'http://127.0.0.1:8123/cb',
    'http://localhost:8123/cb',
    'com.example.app:/cb?code=1',
  ])('followed: %s', (url) => expect(safeRedirect(url)).toBe(url));

  test.each([
    'javascript:alert(1)',
    'http://app.example/cb',
    'http://localhost.evil.example/cb',
    'https://app.example@evil.example/cb',
    'myapp://cb',
    'com.example.app://host/cb',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,x',
    'vbscript:x',
    'blob:https://a/b',
    'file:///etc/passwd',
    'about:blank',
    '/relative',
    '//other.example',
    'https:other.example',
    ' https://app.example/cb',
    'https://app.example/c b',
    'myapp://cb\n',
    '',
    7,
    undefined,
  ])('not followed: %s', (url) => expect(safeRedirect(url)).toBeUndefined());

  test.each([
    ['finish', 'ready', FINISH],
    ['consent', 'consent', 'POST /signin/consent'],
  ])('%s with an address that runs', async (_, state, route) => {
    mock({ ...txn({ state }), [route]: json({ redirect_to: 'javascript:alert(1)' }) });
    await app.open('/signin?txn=txn_1');
    if (state === 'consent') {
      await heading('Give access to your account?');
      await userEvent.setup().click(button('Refuse'));
    }
    await heading('You are not signed in');
    expect(app.went).toEqual([]);
  });

  test('never from the address bar', async () => {
    mock(txn({ state: 'ready' }));
    await app.open('/signin?txn=txn_1&redirect_to=https%3A%2F%2Fevil.example');
    await left();
  });
});

describe('while the installation is in setup', () => {
  const inSetup = () => {
    app.answers.install = () => HttpResponse.json({ state: 'setup', version: '1.0.0' });
  };

  test.each([
    ['/signin?txn=txn_1', 'first_factor', 'Sign in to Odin'],
    ['/signin/second?txn=txn_1', 'second_factor', 'One more step'],
    ['/signin/new-password?txn=txn_1', 'new_password', 'Choose your own password'],
    ['/verify?txn=txn_1', 'verify_email', 'Look in your mail'],
    ['/verify?token=tok-secret', 'first_factor', 'Confirm your address'],
    ['/forgot', 'first_factor', 'Forgot your password?'],
    ['/reset?token=tok-secret', 'first_factor', 'Choose a new password'],
    ['/consent?txn=txn_1', 'consent', 'Give access to your account?'],
    ['/signed-out', 'first_factor', 'You are signed out'],
    ['/error?code=forbidden', 'first_factor', 'You are not signed in'],
  ])('the page of signing in works: %s', async (path, state, name) => {
    inSetup();
    mock(txn({ state }));
    await app.open(path);
    await heading(name);
    expect(app.went).toEqual([]);
  });

  test('the owner signs in and leaves to where the sign-in began', async () => {
    inSetup();
    mock({ ...txn(), 'POST /signin/password': json(transaction({ state: 'ready' })) });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    await left();
  });

  test.each(['/', '/register?txn=txn_1', '/account', '/safe', '/signin', '/nothing'])(
    'being set up, and no sign-in of its own: %s',
    async (path) => {
      inSetup();
      mock();
      await app.open(path);
      await heading('This installation is being set up');
      expect(screen.queryByRole('button')).toBeNull();
      expect(app.went).toEqual([]);
    },
  );
});

describe('a token in the address', () => {
  const cases = [
    ['/reset?token=tok-secret', '/reset', 'Choose a new password', ''],
    ['/verify?token=tok-secret', '/verify', 'Confirm your address', 'POST /register/verify'],
    ['/register?txn=txn_1&invite=tok-secret', '/register?txn=txn_1', 'Create your account', ''],
  ];

  test.each(cases)('%s', async (path, after, name, needs) => {
    const logged = ['log', 'info', 'warn', 'error', 'debug'].map((level) =>
      vi.spyOn(console, level as 'log'),
    );
    const sent: { at: string; to: string; all: string }[] = [];
    app.server.events.on('request:start', ({ request }) => {
      const at = window.location.href;
      const headers = JSON.stringify([...request.headers]);
      void request
        .clone()
        .text()
        .then((body) =>
          sent.push({
            at,
            to: `${request.method} ${new URL(request.url).pathname.replace('/heimdall/v1', '')}`,
            all: request.url + headers + body,
          }),
        );
    });
    mock({ 'POST /register/verify': none });
    const entries = window.history.length;
    await app.open(path);
    await heading(name);
    if (needs) {
      await confirmAddress();
      await screen.findByText('Your address is confirmed');
    }
    expect(where()).toBe(after);
    expect(window.history.length).toBe(entries);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter((one) => one.at.includes('tok-secret'))).toEqual([]);
    expect(sent.filter((one) => one.all.includes('tok-secret')).map((one) => one.to)).toEqual(
      needs ? [needs] : [],
    );
    const kept = [window.localStorage, window.sessionStorage].map((one) => JSON.stringify(one));
    expect([...kept, document.cookie, document.body.innerHTML].join()).not.toContain('tok-secret');
    expect(JSON.stringify(logged.flatMap((one) => one.mock.calls))).not.toContain('tok-secret');
  });

  test('no referrer until it is gone, then the policy of the installation', async () => {
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
    const meta = html.indexOf('<meta name="referrer" content="no-referrer" />');
    expect(meta).toBeGreaterThan(0);
    expect(meta).toBeLessThan(html.search(/<(script|link)\b/));
    let policy: string | undefined;
    app.server.events.on('request:start', () => {
      policy ??= document.querySelector<HTMLMetaElement>('meta[name="referrer"]')?.content;
    });
    await app.open('/reset?token=tok-secret');
    expect(policy).toBe('same-origin');
  });

  test('a token is not handed to a page reached later', async () => {
    const server = mock({ 'POST /password/reset': none });
    await app.open('/signin?txn=txn_1&token=tok-secret');
    await heading('Sign in to Odin');
    goTo('/reset');
    await screen.findByText('Open the link from the mail again, or ask for a new mail.');
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(server.order()).toEqual([GET]);
  });

  test('a token of one page is not used by another', async () => {
    const server = mock({ 'POST /password/reset': none });
    await app.open('/verify?txn=txn_1&invite=tok-secret');
    await waitFor(() => expect(server.count(GET)).toBe(1));
    await app.open('/signin?token=tok-secret');
    await waitFor(() => expect(where()).not.toContain('tok-secret'));
    expect(server.count('POST /password/reset')).toBe(0);
  });
});

/** Every value React keeps for the tree: state, refs and props. */
function kept(element: Element): string {
  const key = Object.keys(element).find((name) => name.startsWith('__reactContainer'))!;
  const seen = new Set<unknown>();
  const found: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string') found.push(value);
    if (typeof value !== 'object' || value === null || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Node) return;
    for (const one of Object.values(value)) walk(one);
  };
  walk(Reflect.get(element, key));
  return found.join('\n');
}

describe('PasswordNotKeptAfterRequest', () => {
  const secret = 'S3cret-that-must-go';
  const gone = async (label: string) => {
    await waitFor(() => expect(field(label).value).toBe(''));
    expect(document.body.innerHTML).not.toContain(secret);
    expect(kept(app.element()!)).not.toContain(secret);
  };

  test.each([
    ['refused', refusal(401, 'invalid_credentials')],
    ['limited', refusal(429, 'rate_limited')],
    ['broken', () => HttpResponse.error()],
  ])('sign-in, %s', async (_, answer) => {
    mock({ 'POST /signin/password': answer });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn('a@example.com', secret);
    await screen.findByRole('alert');
    await gone('Password');
  });

  test('register', async () => {
    mock({ 'POST /register': refusal(500, 'internal_error') });
    await app.open('/register?txn=txn_1');
    await heading('Create your account');
    const user = userEvent.setup();
    await user.type(field('Email'), 'a@example.com');
    await user.type(field('Display name'), 'Ada');
    await user.type(field('Password'), secret);
    await user.click(button('Create account'));
    await screen.findByRole('alert');
    await gone('Password');
  });

  test('reset', async () => {
    mock({ 'POST /password/reset': refusal(400, 'invalid_request', { field: 'password' }) });
    await app.open('/reset?token=tok');
    await heading('Choose a new password');
    const user = userEvent.setup();
    await user.type(field('New password'), secret);
    await user.click(button('Save the password'));
    await screen.findByText('The password is too short or too long.');
    await gone('New password');
  });
});

/** The page as it is seen, without the ids React counts up and without the address that was typed. */
const seen = (typed = '') => ({
  words: app
    .element()!
    .innerHTML.replace(/(id|for|aria-[a-z]+by|aria-controls)="[^"]*"/g, '')
    .replaceAll(typed || '\0', 'the address that was typed'),
  focus: `${document.activeElement?.tagName} ${document.activeElement?.textContent}`,
});

describe('the same whatever the address', () => {
  const twice = async (run: (address: string) => Promise<void>) => {
    const pages = [];
    for (const address of ['known@example.com', 'nobody@example.com']) {
      window.sessionStorage.clear();
      await run(address);
      pages.push(seen(address));
    }
    expect(pages[1]).toEqual(pages[0]);
  };

  test('Register_SameWordsForAnyAddress', async () => {
    mock({ 'POST /register': json(transaction({ state: 'verify_email' })) });
    await twice(async (address) => {
      await app.open('/register?txn=txn_1');
      await heading('Create your account');
      await fill(address);
      await heading('Look in your mail');
      await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
    });
  });

  test('Forgot_SameWords', async () => {
    mock({ 'POST /password/forgot': none });
    await twice(async (address) => {
      await app.open('/forgot');
      await heading('Forgot your password?');
      const user = userEvent.setup();
      await user.type(field('Email'), address);
      await user.click(button('Send the mail'));
      await screen.findByRole('status');
      await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
    });
  });

  test('Errors_InWords_NeverWhichPart', async () => {
    mock({ 'POST /signin/password': refusal(401, 'invalid_credentials') });
    const pages: ReturnType<typeof seen>[] = [];
    for (const [address, password] of [
      ['known@example.com', 'wrong'],
      ['nobody@example.com', PASSWORD],
    ] as const) {
      await app.open('/signin?txn=txn_1');
      await heading('Sign in to Odin');
      await signIn(address, password);
      await screen.findByRole('alert');
      expect(screen.getByRole('alert').textContent).toBe(
        'The details you entered do not match. Check them and try again.',
      );
      expect(app.element()!.querySelector('[aria-invalid="true"]')).toBeNull();
      expect(document.body.textContent).not.toContain('server says');
      pages.push(seen(address));
    }
    expect(pages[1]).toEqual(pages[0]);
  });

  test.each([
    ['domain_not_allowed', 403, 'Addresses of this domain may not sign in here.'],
    ['provider_unavailable', 502, 'The sign-in provider does not answer. Try again later.'],
    ['email_not_verified', 403, 'Confirm your email address first.'],
    ['internal_error', 500, 'server says internal_error'],
  ])('%s in words', async (code, status, words) => {
    mock({ 'POST /signin/password': refusal(status, code) });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    expect((await screen.findByRole('alert')).textContent).toContain(words);
  });
});

describe('one question on a page', () => {
  const ALL = ways({
    password: true,
    email_code: true,
    passkey: false,
    providers: [{ id: 'idp_1', name: 'GitHub', kind: 'github' }],
  });
  const typeAddress = async (address = 'a@example.com') => {
    const user = userEvent.setup();
    await user.type(field('Email'), address);
    await user.click(button('Continue'));
    return user;
  };
  const inputs = () => [...app.element()!.querySelectorAll('input')].filter((one) => !one.hidden);

  test('the address, then the password: nothing is asked of the server in between', async () => {
    const server = mock(txn(ALL));
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    expect(inputs()).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Forgot your password?' })).toBeNull();
    const before = [...server.calls];
    await typeAddress();
    await screen.findByLabelText('Password');
    expect(inputs()).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    expect(screen.getByText('a@example.com')).toBeTruthy();
    expect(server.calls).toEqual(before);
    // The address is in no address bar, history or storage.
    expect(window.location.href + JSON.stringify(window.history.state)).not.toContain(
      'example.com',
    );
    expect(
      JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]),
    ).not.toContain('example.com');
  });

  test('a known and an unknown address: the same page on every question', async () => {
    mock({ ...txn(ALL), 'POST /signin/email-code/send': none });
    const pages: ReturnType<typeof seen>[][] = [];
    for (const address of ['known@example.com', 'nobody@example.com']) {
      await app.open('/signin?txn=txn_1');
      await heading('Sign in to Odin');
      const user = await typeAddress(address);
      const first = await screen.findByLabelText('Password');
      await waitFor(() => expect(document.activeElement).toBe(first));
      const password = seen(address);
      await user.click(button('Mail me a code'));
      const second = await screen.findByLabelText('Code from the mail');
      await waitFor(() => expect(document.activeElement).toBe(second));
      pages.push([password, seen(address)]);
    }
    expect(pages[1]).toEqual(pages[0]);
  });

  test('the way back: by the page and by the browser, with what was typed', async () => {
    mock({ ...txn(ALL), 'POST /signin/email-code/send': none });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    const user = await typeAddress();
    await screen.findByLabelText('Password');
    await user.click(button('Mail me a code'));
    await screen.findByLabelText('Code from the mail');
    // From the code to the question before it, and from there to the start.
    await user.click(button('Use the password instead'));
    await screen.findByLabelText('Password');
    await user.click(button('Use another address'));
    expect((await screen.findByLabelText<HTMLInputElement>('Email')).value).toBe('a@example.com');
    await user.click(button('Continue'));
    await screen.findByLabelText('Password');
    window.history.back();
    expect((await screen.findByLabelText<HTMLInputElement>('Email')).value).toBe('a@example.com');
  });

  test('a refusal does not go with the user to the next question', async () => {
    mock({ ...txn(ALL), 'POST /signin/password': refusal(401, 'invalid_credentials') });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    const user = await signIn();
    await screen.findByRole('alert');
    await user.click(button('Use another address'));
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('no answer: what happened, what is kept, what to do now', async () => {
    mock({ ...txn(ALL), 'POST /signin/password': () => HttpResponse.error() });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    await signIn();
    const said = (await screen.findByRole('alert')).textContent;
    expect(said).toContain('The server does not answer. Check your connection and try again.');
    expect(screen.getByText('What you typed is kept, except passwords and codes.')).toBeTruthy();
    expect(screen.getByText('a@example.com')).toBeTruthy();
  });

  test('one way only, and it is the main one; no way says so', async () => {
    mock(txn(ways({ providers: [{ id: 'idp_1', name: 'GitHub', kind: 'github' }] })));
    await app.open('/signin?txn=txn_1');
    const only = await screen.findByRole('link', { name: 'Continue with GitHub' });
    expect(only.className).toContain('bg-primary');
    expect(inputs()).toHaveLength(0);
    mock(txn(ways({})));
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    expect(
      await screen.findByText(
        'There is no way to sign in here with this browser. Ask who runs this page.',
      ),
    ).toBeTruthy();
  });
});

const INVITE = 'aB3_-'.repeat(9);
const KEY = 'odin.portal.invite';

describe('an invitation without a transaction', () => {
  const begin = async () => {
    await app.open(`/register?invite=${INVITE}`);
    await waitFor(() => expect(app.went).toHaveLength(1));
    return new URL(app.went[0]!);
  };

  test.each([false, true])('begins a sign-in that asks, signed in: %s', async (signedIn) => {
    if (signedIn) keepSession();
    const server = mock();
    const to = await begin();
    expect(to.pathname).toBe('/heimdall/authorize');
    expect(to.searchParams.get('prompt')).toBe('login');
    expect(to.href).not.toContain(INVITE);
    expect(window.location.search).toBe('');
    expect(window.sessionStorage.getItem(KEY)).toBe(INVITE);
    expect(JSON.stringify(window.localStorage)).not.toContain(INVITE);
    expect(server.calls).toEqual([]);
  });

  test('on the return: out of the storage, and used for that transaction', async () => {
    const server = mock({ 'POST /register': json(transaction({ state: 'verify_email' })) });
    await begin();
    const watch: string[] = [];
    const look = new MutationObserver(() => {
      if (document.querySelector('input[name="password"]')) watch.push(where());
    });
    look.observe(document.body, { subtree: true, childList: true });
    await app.open('/signin?txn=txn_1');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    await heading('Create your account');
    look.disconnect();
    expect(watch).toEqual([]);
    expect(where()).toBe('/register?txn=txn_1');
    await fill('a@example.com');
    await heading('Look in your mail');
    expect(server.calls[1]!.body).toMatchObject({ invite: INVITE, transaction: 'txn_1' });
  });

  test('the sign-in page is still reached from there', async () => {
    mock();
    await begin();
    await app.open('/signin?txn=txn_1');
    await heading('Create your account');
    await userEvent.setup().click(screen.getByRole('link', { name: 'Back to signing in' }));
    await heading('Sign in to Odin');
  });

  test('not handed to another transaction', async () => {
    const server = mock({
      'GET /signin/transaction/txn_2': json(transaction({ transaction: 'txn_2' })),
      'POST /register': json(transaction({ transaction: 'txn_2', state: 'verify_email' })),
    });
    await begin();
    await app.open('/signin?txn=txn_1');
    await heading('Create your account');
    goTo('/register?txn=txn_2');
    await waitFor(() => expect(server.count('GET /signin/transaction/txn_2')).toBe(1));
    await screen.findByRole('button', { name: 'Create account' });
    await fill('a@example.com');
    await waitFor(() => expect(server.count('POST /register')).toBe(1));
    expect(JSON.stringify(server.calls.at(-1)!.body)).not.toContain(INVITE);
  });

  test.each(['/signed-out', '/error?code=access_denied', '/register?txn=txn_1', '/signin'])(
    'gone after a first return to %s',
    async (path) => {
      const server = mock({ 'POST /register': json(transaction({ state: 'verify_email' })) });
      await begin();
      await app.open(path);
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
      // A return to the registration itself takes nothing either.
      if (!path.startsWith('/register')) await app.open('/register?txn=txn_1');
      await heading('Create your account');
      await fill('a@example.com');
      await waitFor(() => expect(server.count('POST /register')).toBe(1));
      expect(JSON.stringify(server.calls.at(-1)!.body)).not.toContain(INVITE);
    },
  );

  test.each(['consent', 'ready'])('dropped when the return is %s', async (state) => {
    mock(txn({ state }));
    await begin();
    await app.open('/signin?txn=txn_1');
    if (state === 'ready') await waitFor(() => expect(app.went).toContain(REDIRECT));
    else await heading('Give access to your account?');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(where()).not.toContain('/register');
  });

  test.each(['short', `${INVITE} x`, `${'a'.repeat(40)}<`, 'a'.repeat(200)])(
    'only the form of a token is kept or taken: %s',
    async (bad) => {
      await app.open(`/register?invite=${encodeURIComponent(bad)}`);
      await waitFor(() => expect(window.location.pathname).not.toBe('/register'));
      expect(window.sessionStorage.getItem(KEY)).toBeNull();

      const server = mock({ 'POST /register': json(transaction({ state: 'verify_email' })) });
      window.sessionStorage.setItem(KEY, bad);
      await app.open('/signin?txn=txn_1');
      await heading('Sign in to Odin');
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
      expect(server.count('POST /register')).toBe(0);
    },
  );

  test('registration closed: the page says so', async () => {
    mock(txn({ registration: 'closed' }));
    await begin();
    await app.open('/signin?txn=txn_1');
    await heading('Registration is closed');
    expect(screen.getByText('New accounts are not made here.')).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });
});

describe('send again', () => {
  const RESEND = 'POST /register/resend';
  const clock = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const open = async (route: Route) => {
    const server = mock({ ...txn({ state: 'verify_email' }), [RESEND]: route });
    clock();
    await app.open('/verify?txn=txn_1');
    await heading('Look in your mail');
    return server;
  };
  const wait = async (seconds: number) => {
    const again = await screen.findByRole<HTMLButtonElement>('button', {
      name: `Send again in ${seconds} s`,
    });
    expect(again.disabled).toBe(true);
  };
  const ready = () => waitFor(() => expect(button('Send again').disabled).toBe(false));

  test('60 seconds from the arrival and after each use', async () => {
    const server = await open(none);
    const user = userEvent.setup();
    for (const uses of [1, 2]) {
      await wait(60);
      vi.advanceTimersByTime(59_000);
      await wait(1);
      await user.click(button('Send again in 1 s'));
      expect(server.count(RESEND)).toBe(uses - 1);
      vi.advanceTimersByTime(1000);
      await ready();
      await user.click(button('Send again'));
      const said = await screen.findByText(
        'If your address can be confirmed, a new mail is on its way.',
      );
      await waitFor(() => expect(document.activeElement).toBe(said));
    }
    expect(server.order()).toEqual([GET, RESEND, RESEND]);
    expect(server.calls[1]!.body).toEqual({ transaction: 'txn_1' });
    expect(server.calls[1]!.authorization).toBeNull();
  });

  test('rate_limited counts down', async () => {
    const server = await open(refusal(429, 'rate_limited', undefined, { 'Retry-After': '90' }));
    vi.advanceTimersByTime(60_000);
    await ready();
    await userEvent.setup().click(button('Send again'));
    expect(await screen.findByText('Try again in 90 seconds.')).toBeTruthy();
    vi.advanceTimersByTime(61_000);
    expect(await screen.findByText('Try again in 29 seconds.')).toBeTruthy();
    expect(button('Send again').disabled).toBe(true);
    expect(screen.queryByText(/a new mail is on its way/)).toBeNull();
    vi.advanceTimersByTime(29_000);
    await ready();
    expect(server.count(RESEND)).toBe(1);
  });

  test('an expired transaction', async () => {
    await open(refusal(410, 'transaction_expired'));
    vi.advanceTimersByTime(60_000);
    await ready();
    await userEvent.setup().click(button('Send again'));
    await heading('You are not signed in');
  });
});

describe('finish, once', () => {
  test('under StrictMode and more renders', async () => {
    let answer: (response: Response) => void = () => {};
    const server = mock({
      ...txn({ state: 'ready' }),
      [FINISH]: () => new Promise<Response>((done) => (answer = done)),
    });
    await app.open('/signin?txn=txn_1');
    await waitFor(() => expect(server.count(FINISH)).toBe(1));
    const user = userEvent.setup();
    await user.click(button('Light or dark: System'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Dark' }));
    await user.click(button('Language: English'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Nederlands' }));
    await screen.findByText('Laden');
    answer(HttpResponse.json({ redirect_to: REDIRECT }));
    await left();
    expect(server.count(FINISH)).toBe(1);
  });

  test('while the address changes under it', async () => {
    let answer: (response: Response) => void = () => {};
    const server = mock({
      ...txn({ state: 'ready' }),
      [FINISH]: () => new Promise<Response>((done) => (answer = done)),
    });
    await app.open('/signin?txn=txn_1');
    await waitFor(() => expect(server.count(FINISH)).toBe(1));
    goTo('/signin/second?txn=txn_1');
    await new Promise((done) => setTimeout(done, 0));
    await new Promise((done) => setTimeout(done, 0));
    expect(window.location.pathname).toBe('/signin/second');
    expect(screen.queryByRole('heading', { name: 'You are not signed in' })).toBeNull();
    answer(HttpResponse.json({ redirect_to: REDIRECT }));
    await left();
    expect(server.count(FINISH)).toBe(1);
  });

  test('after a reload, while it was on its way', async () => {
    const server = mock({
      ...txn({ state: 'ready' }),
      [FINISH]: () => new Promise<Response>(() => {}),
    });
    await app.open('/signin?txn=txn_1');
    await waitFor(() => expect(server.count(FINISH)).toBe(1));
    await app.open('/signin?txn=txn_1');
    await heading('You are not signed in');
    expect(server.count(FINISH)).toBe(1);
  });

  test('it may be tried again after a fault', async () => {
    const server = mock({
      ...txn({ state: 'ready' }),
      [FINISH]: refusal(503, 'cache_unavailable'),
    });
    await app.open('/signin?txn=txn_1');
    await screen.findByRole('alert');
    server.table[FINISH] = json({ redirect_to: REDIRECT });
    await userEvent.setup().click(button('Try again'));
    await left();
    expect(server.count(FINISH)).toBe(2);
  });
});

test('text of the server and of a client is only ever text', async () => {
  const bad = '<img src="https://evil.example/x" onerror="alert(1)">';
  app.settings({
    signin_title: { en: `${bad} title` },
    terms_url: 'javascript:alert(1)',
    privacy_url: 'data:text/html,x',
  });
  mock(
    txn({
      client: { id: 'cli_x', name: `${bad} {{name}} $t(app.name)` },
      ...ways({ providers: [{ id: 'idp_1', name: `${bad} idp`, kind: 'oidc' }] }),
    }),
  );
  await app.open('/signin?txn=txn_1');
  await heading('Sign in to Odin');
  expect(screen.getByText(`${bad} {{name}} $t(app.name)`).closest('p')?.textContent).toBe(
    `to continue to ${bad} {{name}} $t(app.name)`,
  );
  expect(screen.getByText(`${bad} title`)).toBeTruthy();
  expect(screen.getByRole('link', { name: `Continue with ${bad} idp` })).toBeTruthy();
  expect(document.querySelector('img')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Terms' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Privacy' })).toBeNull();
});

test.each(['<b>pwned</b>', 'constructor', 'your account is locked'])(
  'a code of the address that is not known: %s',
  async (code) => {
    await app.open(`/error?code=${encodeURIComponent(code)}`);
    await heading('You are not signed in');
    expect(screen.getByText('Signing in did not work.')).toBeTruthy();
    expect(document.body.textContent).not.toContain(code);
  },
);

test('a known code, and the way back', async () => {
  await app.open('/error?code=provider_unavailable&txn=txn_1');
  await heading('You are not signed in');
  expect(screen.getByText('provider_unavailable')).toBeTruthy();
  const back = screen.getByRole('link', { name: 'Back to signing in' });
  expect(back.getAttribute('href')).toBe('/signin?txn=txn_1');
});

test.each([
  ['30', 30],
  [undefined, 60],
  ['soon', 60],
  ['-5', 60],
])('RateLimited_CountsDown, Retry-After %s', async (header, wait) => {
  const headers: Record<string, string> = header ? { 'Retry-After': header } : {};
  const server = mock({
    'POST /signin/password': refusal(429, 'rate_limited', undefined, headers),
  });
  await app.open('/signin?txn=txn_1');
  await heading('Sign in to Odin');
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const user = await signIn();
  expect(await screen.findByText(`Try again in ${wait} seconds.`)).toBeTruthy();
  expect(button('Sign in').disabled).toBe(true);
  vi.advanceTimersByTime(1000);
  expect(await screen.findByText(`Try again in ${wait - 1} seconds.`)).toBeTruthy();
  vi.advanceTimersByTime((wait - 2) * 1000);
  expect(await screen.findByText('Try again in 1 second.')).toBeTruthy();
  await user.type(field('Password'), `${PASSWORD}{Enter}`);
  // Also a form that is sent without its button.
  fireEvent.submit(field('Password').closest('form')!);
  await new Promise((done) => setImmediate(done));
  expect(server.count('POST /signin/password')).toBe(1);
  vi.advanceTimersByTime(1000);
  await waitFor(() => expect(button('Sign in').disabled).toBe(false));
});

test('a browser with a session: the page works, and its token stays at home', async () => {
  const server = mock({ 'POST /signin/password': refusal(401, 'invalid_credentials') });
  keepSession();
  await app.open('/signin?txn=txn_1');
  await heading('Sign in to Odin');
  await waitFor(() => expect(app.asked).toContain('/heimdall/v1/me'));
  await signIn();
  await screen.findByRole('alert');
  expect(server.order()).toEqual([GET, 'POST /signin/password']);
  expect(server.calls.map((one) => one.authorization)).toEqual([null, null]);
  expect(app.asked.filter((one) => one === '/heimdall/token')).toHaveLength(1);
  expect(where()).toBe('/signin?txn=txn_1');
  expect(app.went).toEqual([]);
});

describe('FormsWorkByKeyboard', () => {
  const focused = (element: () => Element) =>
    waitFor(() => expect(document.activeElement).toBe(element()));

  test('first field, errors, the heading after a change, autocomplete, paste', async () => {
    const server = mock({ 'POST /signin/password': refusal(401, 'invalid_credentials') });
    await app.open('/signin?txn=txn_1');
    await heading('Sign in to Odin');
    const user = userEvent.setup();
    await focused(() => field('Email'));
    expect(field('Email').autocomplete).toBe('username');

    // Empty: the first error, tied to its field.
    await user.keyboard('{Enter}');
    await focused(() => field('Email'));
    expect(field('Email').getAttribute('aria-invalid')).toBe('true');
    expect(field('Email')).toHaveProperty('ariaInvalid');
    const described = field('Email').getAttribute('aria-describedby')!;
    expect(document.getElementById(described)?.textContent).toBe('Fill in this field.');

    await user.paste('a@example.com');
    await user.keyboard('{Enter}');
    // The next question: its field has the focus, so that typing goes on.
    await focused(() => field('Password'));
    expect(field('Password').autocomplete).toBe('current-password');
    await user.keyboard('{Enter}');
    await focused(() => field('Password'));
    await user.paste(PASSWORD);
    expect(field('Password').value).toBe(PASSWORD);
    await user.keyboard('{Enter}');
    // A refusal of the whole form: its sentence, which the field names.
    const alert = await screen.findByRole('alert');
    await focused(() => alert.parentElement!);
    expect(field('Password').getAttribute('aria-describedby')).toContain('refusal');

    server.table['POST /signin/password'] = json(transaction({ state: 'second_factor' }));
    await user.type(field('Password'), `${PASSWORD}{Enter}`);
    const title = await heading('One more step');
    await focused(() => title);
  });

  test.each([
    ['/register?txn=txn_1', 'Email', ['username', 'name', 'new-password']],
    ['/forgot', 'Email', ['username']],
    ['/reset?token=tok', 'New password', ['new-password']],
  ])('%s', async (path, first, values) => {
    mock();
    await app.open(path);
    await focused(() => field(first));
    const inputs = [...app.element()!.querySelectorAll<HTMLInputElement>('form input')];
    const own = inputs.filter((one) => one.type !== 'checkbox');
    expect(own.map((one) => one.autocomplete)).toEqual(values);
    const user = userEvent.setup();
    for (const input of own) {
      await user.click(input);
      await user.paste('pasted');
      expect(input.value).toBe('pasted');
    }
  });
});

// Colour contrast and widths need a layout, which jsdom has not: the two widths only set what a
// script could ask for. The design package tests its tokens.
describe.each(['light', 'dark'])('axe, %s theme', (theme) => {
  describe.each([360, 1280])('width %i', (width) => {
    test.each([
      ['/signin?txn=txn_1', 'first_factor'],
      ['/signin/second?txn=txn_1', 'second_factor'],
      ['/signin/new-password?txn=txn_1', 'new_password'],
      ['/register?txn=txn_1', 'first_factor'],
      ['/verify?txn=txn_1', 'verify_email'],
      ['/verify?token=tok', 'first_factor'],
      ['/forgot', 'first_factor'],
      ['/reset?token=tok', 'first_factor'],
      ['/reset', 'first_factor'],
      ['/consent?txn=txn_1', 'consent'],
      ['/signed-out', 'first_factor'],
      ['/error?code=forbidden', 'first_factor'],
    ])('axe %s', async (path, state) => {
      window.innerWidth = width;
      app.settings({ terms_url: '/terms', signin_title: { en: 'Welcome' } });
      window.localStorage.setItem('odin.theme', theme);
      mock({
        ...txn({
          state,
          ways: {
            password: true,
            email_code: true,
            passkey: false,
            providers: [{ id: 'idp_1', name: 'Google', kind: 'google' }],
          },
        }),
        'POST /register/verify': none,
        'POST /signin/password': refusal(429, 'rate_limited'),
      });
      await app.open(path);
      await screen.findByRole('heading', { level: 1 });
      await waitFor(() =>
        expect(screen.queryByRole('status', { name: '' })?.textContent).not.toBe('Loading'),
      );
      await waitFor(() => expect(document.documentElement.dataset['theme']).toBe(theme));
      if (path.startsWith('/signin?')) {
        await signIn();
        await screen.findByRole('alert');
      }
      const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
      expect(result.violations.map((one) => `${one.id}: ${one.help}`)).toEqual([]);
    });
  });
});
