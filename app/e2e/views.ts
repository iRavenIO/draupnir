// Every view of the portal with made-up answers: what the pictures and the tests of the look open. Everything is invented, and the clock stands still.
import { expect, type Page, type Route } from '@playwright/test';

import { muninn } from '../src/mocks/muninn';
import { answerOf, brands, hostOf, markAt, type TestBrand } from './brands';
import { withoutBarRoom } from './serve';

export const now = new Date('2026-12-24T09:42:00Z');
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

type Answer = {
  status?: number;
  json?: unknown;
  headers?: Record<string, string>;
  contentType?: string;
  body?: string;
};
/** An answer, or nothing at all: the request stays on its way, or fails as on a lost network. */
type Given = Answer | 'never' | 'offline';

const refused = (status: number, code: string, headers = {}): Answer => ({
  status,
  headers,
  json: { error: { code, message: 'The service has a fault.', request_id: 'req_7Hq2' } },
});

const TXN = '/heimdall/v1/signin/transaction/made-up';
const at = (path: string) => `/heimdall/v1${path}`;
const github = { id: 'idp_1', name: 'GitHub', kind: 'github' };
const transaction = (over: Record<string, unknown> = {}) => ({
  json: {
    transaction: 'made-up',
    mode: 'oidc',
    state: 'first_factor',
    ways: { password: true, email_code: true, passkey: true, providers: [github] },
    client: { id: 'cli_aviary', name: 'Aviary', redirect_host: hostOf(brands[0]) },
    registration: 'open',
    scopes: [],
    ...over,
  },
});

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = `${part({ alg: 'ES256' })}.${part({ sub: 'usr_1' })}.sig`;
const session = (id: string, days: number, over = {}) => ({
  id,
  client: { id: 'cli_portal', name: 'Aviary' },
  ua: 'Safari on macOS',
  created_at: ago(days + 9),
  last_seen_at: ago(days),
  current: false,
  ...over,
});
const USAGE = '/huginn/v1/usage/me';
const ACCESS = '/muninn/v1/spaces/me/access';
// Muninn gives only the id of a member; the name and address are on Heimdall's card.
const member = { id: 'usr_01kd7q9m2v4x8f3a' };
const CARD = `/heimdall/v1/members/${member.id}/card`;
const card = { ...member, display_name: 'Ingrid Solberg', email: 'ingrid@example.org' };
const asked = (id: string, state: string, reason: string, over = {}) => ({
  ...{ id, state, reason, member, hours: 24, asked_at: ago(1), until: null },
  ...over,
});
const opening = (days: number, route: string, basis = 'logged') => ({
  ...{ at: ago(days), member, route: `GET /muninn/v1/spaces/{space}/${route}`, file: null },
  ...{ query: route === 'search' ? 'search' : null, basis, grant: null },
});
const usual: Record<string, Given> = {
  '/odin/v1/install': { json: { state: 'installed', version: '1.0.0' } },
  '/odin/v1/brand': { json: answerOf(brands[0]) },
  '/odin/v1/portal': { json: {} },
  [TXN]: transaction(),
  '/heimdall/token': {
    json: {
      ...{ access_token: token, token_type: 'Bearer', expires_in: 600 },
      ...{ refresh_token: 'refresh-1', id_token: token },
    },
  },
  [at('/me')]: {
    json: {
      ...{ id: 'usr_1', email: 'ada@example.org', display_name: 'Ada Berg', language: 'en' },
      ...{ has_password: true, totp_enabled: false, role: 'user' },
    },
  },
  [at('/me/passkeys')]: {
    json: {
      passkeys: [{ id: 'psk_1', name: 'Laptop', created_at: ago(40), last_used_at: ago(1) }],
    },
  },
  [at('/me/identities')]: {
    json: {
      identities: [{ id: 'idn_1', provider: github, created_at: ago(90), last_used_at: ago(5) }],
    },
  },
  [at('/me/sessions')]: {
    json: {
      sessions: [
        session('ses_1', 0, { current: true }),
        session('ses_2', 3, { ua: 'Firefox on Windows' }),
      ],
    },
  },
  [at('/me/keys')]: {
    json: {
      keys: [
        { id: 'key_1', name: 'Notebook', hint: '9f2c', created_at: ago(12), last_used_on: ago(2) },
        {
          ...{ id: 'key_2', name: 'Report of every month for the library', hint: 'x4Tq' },
          ...{ created_at: ago(400), expires_at: '2027-01-31T22:59:59Z', last_used_on: ago(0) },
        },
        { id: 'key_3', name: 'Phone', hint: 'Lm08', created_at: ago(1), last_used_on: null },
      ],
    },
  },
  [USAGE]: {
    json: {
      today: { credits: 214_000, calls: 14 },
      month: { credits: 6_240_000, calls: 412 },
      ceilings: [
        {
          ...{ subject_kind: 'user', window: 'month', used_percent: 62 },
          ...{ limit_credits: 10_000_000, used_credits: 6_240_000 },
          resets_at: '2026-12-31T23:00:00Z',
        },
        {
          ...{ subject_kind: 'group', window: 'week', used_percent: 91 },
          resets_at: '2026-12-27T23:00:00Z',
        },
        {
          ...{ subject_kind: 'key', window: 'day', used_percent: 100 },
          ...{ limit_credits: 500_000, used_credits: 500_000 },
          resets_at: '2026-12-24T23:00:00Z',
        },
      ],
      rows: Array.from({ length: 30 }, (_, k) => ({
        day: ago(k).slice(0, 10),
        name: ['writer', 'Reader of long reports', 'images'][k % 3],
        credits: k % 7 === 5 ? 0 : 90_000 + ((k * 137_000) % 430_000),
        calls: 3 + ((k * 5) % 17),
      })),
    },
  },
  [CARD]: { json: card },
  [`${ACCESS}/requests`]: {
    json: {
      requests: [
        asked('req_1', 'asked', 'You asked why your notes of last week are missing.'),
        asked('req_2', 'granted', 'To look at a file that does not open', {
          until: '2026-12-25T08:00:00Z',
        }),
      ],
    },
  },
  [ACCESS]: {
    json: {
      records: [
        opening(0, 'files/{file}', 'consent'),
        opening(1, 'files', 'consent'),
        opening(9, 'search'),
        opening(30, 'memory'),
      ],
      next_cursor: 'c1',
    },
  },
};

export interface View {
  no: string;
  name: string;
  path: string;
  with?: Record<string, Given>;
  signedIn?: true;
  /** What is done after the page is there. */
  opens?: (page: Page) => Promise<void>;
  /** The name of the product, where it is not the brand's. */
  product?: string;
  /** The browser cannot make the proof that a sign-in starts with, as on an address without TLS. */
  noProof?: boolean;
  /** A state, of which one width is enough in the pictures. */
  once?: 'desktop' | 'phone';
  /** What shows that the page is there, when it is not a heading. */
  shows?: RegExp;
}

const press = (page: Page, name: string | RegExp) =>
  page
    .getByRole('button', typeof name === 'string' ? { name, exact: true } : { name })
    .first()
    .click();
const type = (page: Page, label: string | RegExp, value: string) =>
  page.getByLabel(label).first().fill(value);
const ADDRESS = /^Email/;

/** To the question of the password: the same page before, the next one after the change. */
async function toPassword(page: Page) {
  await type(page, ADDRESS, 'ada@example.org');
  const password = page.getByLabel(/^Password$/);
  if (!(await password.isVisible())) await press(page, 'Continue');
  await expect(password).toBeVisible();
}
async function withPassword(page: Page) {
  await toPassword(page);
  await type(page, /^Password$/, 'not the password');
  await press(page, 'Sign in');
}
async function toCode(page: Page) {
  await toPassword(page);
  await press(page, /Mail me a code/);
  await expect(page.getByLabel(/Code from the mail/)).toBeVisible();
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const over = (page: Page, name: string) => button(page, name).hover();
/** Pressed and not let go. */
async function hold(page: Page, name: string) {
  await over(page, name);
  await page.mouse.down();
}
/** By the keyboard, as only that shows the ring. */
async function reach(page: Page, name: string) {
  for (let k = 0; k < 9; k += 1) {
    await page.keyboard.press('Tab');
    if (await button(page, name).evaluate((one) => one === document.activeElement)) return;
  }
  throw new Error(`${name} is not reached by the keyboard`);
}
const alert = (page: Page) => expect(page.getByRole('alert').first()).toBeVisible();

const none: Answer = { status: 204 };
const signin = '/signin?txn=made-up';
const consent = {
  state: 'consent',
  client: { id: 'cli_app', name: 'Paperwing', redirect_host: 'paperwing.example' },
  scopes: ['openid', 'email', 'huginn.call', 'muninn.user', 'other.thing'],
};
const PASSWORD = at('/signin/password');
const FORGOT = at('/password/forgot');
const reset = '/reset?token=made-up';
const verify = '/verify?token=made-up';

// A page that holds the portal in a frame. Its own heading is only for the reader.
const frame = `<!doctype html><html lang="en"><title>Another page</title>
<body><main>
<h1 style="position:absolute;opacity:0">Another page</h1>
<iframe title="The portal" src="${signin}" style="position:fixed;inset:0;border:0;width:100%;height:100%">
</iframe></main></body></html>`;

const security = { path: '/account/security', signedIn: true } as const;
const me = (over: object): Given => ({
  json: { ...(usual[at('/me')] as { json: object }).json, ...over },
});
const good = { [at('/me')]: me({ has_totp: true }) };
const withoutTotp = {
  [at('/me')]: me({ has_totp: false }),
  [at('/me/totp')]: {
    json: {
      secret: 'JBSWY3DPEHPK3PXP',
      uri: 'otpauth://totp/Aviary:ada?secret=JBSWY3DPEHPK3PXP',
    },
  },
};
/** The sign-in is older than ten minutes. */
const again: Answer = {
  status: 403,
  json: {
    error: {
      code: 'forbidden',
      message: 'Sign in again.',
      details: { reason: 'sign_in_again' },
      request_id: 'req_7Hq2',
    },
  },
};
async function newAddress(page: Page) {
  await type(page, 'New email address', 'ada@new.example.org');
  await type(page, /^Password$/, 'not the password');
  await press(page, 'Change the address');
}

export const views: View[] = [
  { no: 'D01', name: 'signin', path: signin },
  {
    no: 'D01',
    name: 'signin-typed',
    path: signin,
    opens: (page) => type(page, ADDRESS, 'ada@example.org'),
  },
  { no: 'D01', name: 'signin-password', path: signin, opens: toPassword },
  {
    no: 'D01',
    name: 'signin-empty',
    path: signin,
    opens: (page) => page.getByLabel(ADDRESS).press('Enter'),
  },
  {
    no: 'D01',
    name: 'signin-waiting',
    path: signin,
    with: { [PASSWORD]: 'never' },
    opens: withPassword,
  },
  {
    no: 'D01',
    name: 'signin-wrong',
    path: signin,
    with: { [PASSWORD]: refused(401, 'invalid_credentials') },
    opens: async (page) => {
      await withPassword(page);
      await alert(page);
    },
  },
  {
    no: 'D01',
    name: 'signin-too-many',
    path: signin,
    with: { [PASSWORD]: refused(429, 'rate_limited', { 'Retry-After': '45' }) },
    opens: async (page) => {
      await withPassword(page);
      await alert(page);
    },
  },
  {
    no: 'D01',
    name: 'signin-offline',
    path: signin,
    with: { [PASSWORD]: 'offline' },
    opens: async (page) => {
      await withPassword(page);
      await alert(page);
    },
  },
  {
    no: 'D01',
    name: 'signin-long-address',
    path: signin,
    opens: async (page) => {
      await type(page, ADDRESS, 'maximiliane.von-hohenberg-lichtenstein@verwaltung.example.org');
      await press(page, 'Continue');
      await expect(page.getByLabel(/^Password$/)).toBeVisible();
    },
  },
  {
    no: 'D01',
    name: 'signin-long-product',
    path: signin,
    product: 'Rabenschwarmverwaltung of the northern islands',
  },
  { no: 'D01', name: 'main-hover', path: signin, opens: (page) => over(page, 'Continue') },
  { no: 'D01', name: 'main-pressed', path: signin, opens: (page) => hold(page, 'Continue') },
  { no: 'D01', name: 'main-focus', path: signin, opens: (page) => reach(page, 'Continue') },
  { no: 'D01', name: 'quiet-hover', path: signin, opens: (page) => over(page, 'Use a passkey') },
  { no: 'D01', name: 'quiet-pressed', path: signin, opens: (page) => hold(page, 'Use a passkey') },
  { no: 'D01', name: 'quiet-focus', path: signin, opens: (page) => reach(page, 'Use a passkey') },
  {
    no: 'D01',
    name: 'signin-longest-word',
    path: signin,
    product: 'Rabenschwarmverwaltungsgesellschaft',
  },
  {
    no: 'D01',
    name: 'signin-one-way',
    path: signin,
    with: {
      [TXN]: transaction({
        ways: { password: false, email_code: false, passkey: false, providers: [github] },
        registration: 'closed',
      }),
    },
  },
  {
    no: 'D02',
    name: 'code',
    path: signin,
    with: { [at('/signin/email-code/send')]: none },
    opens: toCode,
  },
  {
    no: 'D02',
    name: 'code-wrong',
    path: signin,
    with: {
      [at('/signin/email-code/send')]: none,
      [at('/signin/email-code/verify')]: refused(401, 'invalid_grant'),
    },
    opens: async (page) => {
      await toCode(page);
      await type(page, /Code from the mail/, '12345678');
      await page.getByLabel(/Code from the mail/).press('Enter');
      await alert(page);
    },
  },
  {
    no: 'D03',
    name: 'second',
    path: '/signin/second?txn=made-up',
    with: { [TXN]: transaction({ state: 'second_factor' }) },
  },
  {
    no: 'D03',
    name: 'second-recovery',
    path: '/signin/second?txn=made-up',
    with: { [TXN]: transaction({ state: 'second_factor' }) },
    opens: (page) => press(page, 'Use a recovery code'),
  },
  {
    no: 'D03',
    name: 'new-password',
    path: '/signin/new-password?txn=made-up',
    with: { [TXN]: transaction({ state: 'new_password' }) },
  },
  {
    no: 'D03',
    name: 'new-password-refused',
    path: '/signin/new-password?txn=made-up',
    with: {
      [TXN]: transaction({ state: 'new_password' }),
      [at('/signin/new-password')]: {
        status: 400,
        json: {
          error: { code: 'invalid_request', message: 'refused', details: { field: 'password' } },
        },
      },
    },
    opens: async (page) => {
      await type(page, 'New password', 'the one that was given');
      await press(page, 'Save the password');
      await expect(page.getByText(/^This password cannot be used/)).toBeVisible();
    },
  },
  {
    no: 'D03',
    name: 'unknown-state',
    path: '/signin?txn=made-up',
    with: { [TXN]: transaction({ state: 'later' }) },
  },
  { no: 'D04', name: 'register', path: '/register?txn=made-up' },
  {
    no: 'D04',
    name: 'register-terms-empty',
    path: '/register?txn=made-up',
    with: { '/odin/v1/portal': { json: { terms_url: '/terms' } } },
    opens: async (page) => {
      await page.getByLabel(ADDRESS).press('Enter');
      await alert(page);
    },
  },
  {
    no: 'D04',
    name: 'register-closed',
    path: '/register?txn=made-up',
    with: { [TXN]: transaction({ registration: 'closed' }) },
  },
  {
    no: 'D05',
    name: 'invitation',
    path: `/register?invite=${'aB3_-'.repeat(9)}`,
    // Heimdall answers without a page, so the browser stays here.
    with: { '/heimdall/authorize': { status: 204 } },
    shows: /Loading/,
  },
  {
    no: 'D05',
    name: 'invitation-register',
    path: `/register?txn=made-up&invite=${'aB3_-'.repeat(9)}&email=ada%40example.org`,
  },
  {
    no: 'D05',
    name: 'invitation-failed',
    path: `/register?invite=${'aB3_-'.repeat(9)}`,
    noProof: true,
  },
  {
    no: 'D06',
    name: 'mail-sent',
    path: '/register?txn=made-up',
    with: { [at('/register')]: transaction({ state: 'verify_email' }) },
    opens: async (page) => {
      await type(page, ADDRESS, 'ada@example.org');
      await type(page, 'Display name', 'Ada Berg');
      await type(page, /^Password$/, 'correct horse battery');
      await press(page, 'Create account');
      await expect(page.getByRole('heading', { name: 'Look in your mail' })).toBeVisible();
    },
  },
  {
    no: 'D06',
    name: 'verify-sent',
    path: '/verify?txn=made-up',
    with: { [TXN]: transaction({ state: 'verify_email' }) },
  },
  { no: 'D07', name: 'verify-ask', path: verify },
  {
    no: 'D07',
    name: 'verify-password',
    path: verify,
    with: { [at('/register/verify')]: refused(403, 'password_required') },
    opens: async (page) => {
      await press(page, /^Confirm/);
      await expect(page.getByLabel(/^Password$/)).toBeVisible();
    },
  },
  {
    no: 'D07',
    name: 'verify-refused',
    path: verify,
    with: { [at('/register/verify')]: refused(401, 'invalid_grant') },
    opens: async (page) => {
      await press(page, /^Confirm/);
      await alert(page);
    },
  },
  {
    no: 'D08',
    name: 'verified',
    path: `${verify}&txn=made-up`,
    with: { [TXN]: refused(410, 'transaction_expired'), [at('/register/verify')]: none },
    opens: async (page) => {
      await press(page, /^Confirm/);
      await expect(page.getByText('Your address is confirmed')).toBeVisible();
    },
  },
  { no: 'D09', name: 'forgot', path: '/forgot?txn=made-up' },
  {
    no: 'D09',
    name: 'forgot-sent',
    path: '/forgot?txn=made-up',
    with: { [FORGOT]: none },
    opens: async (page) => {
      await type(page, ADDRESS, 'ada@example.org');
      await page.getByLabel(ADDRESS).press('Enter');
      await expect(page.getByRole('status').first()).toBeVisible();
    },
  },
  { no: 'D10', name: 'reset', path: reset },
  { no: 'D10', name: 'reset-no-token', path: '/reset' },
  {
    no: 'D10',
    name: 'reset-done',
    path: reset,
    with: { [at('/password/reset')]: none },
    opens: async (page) => {
      await type(page, 'New password', 'correct horse battery');
      await page.getByLabel('New password').press('Enter');
      await expect(page.getByRole('status').first()).toBeVisible();
    },
  },
  {
    no: 'D11',
    name: 'consent',
    path: '/consent?txn=made-up',
    with: { [TXN]: transaction(consent) },
  },
  {
    no: 'D11',
    name: 'consent-no-return',
    path: '/consent?txn=made-up',
    with: { [TXN]: transaction({ ...consent, client: { id: 'cli_app', name: 'Paperwing' } }) },
  },
  {
    no: 'D11',
    name: 'consent-long-name',
    path: '/consent?txn=made-up',
    with: {
      [TXN]: transaction({
        ...consent,
        client: { ...consent.client, name: 'The very long name of an application for all papers' },
      }),
    },
  },
  { no: 'D12', name: 'signed-out', path: '/signed-out' },
  { no: 'D13', name: 'error-expired', path: '/error?code=transaction_expired' },
  { no: 'D13', name: 'error-provider', path: '/error?code=provider_unavailable&txn=made-up' },
  { no: 'D13', name: 'error-unknown', path: '/error?code=made-up' },
  {
    no: 'D14',
    name: 'frame-words-and-links',
    path: signin,
    with: {
      '/odin/v1/portal': {
        json: {
          signin_title: { en: 'Welcome to the Aviary' },
          signin_text: { en: 'Use the address you gave the keeper.' },
          ...{ terms_url: '/terms', privacy_url: '/privacy', support_url: '/help' },
        },
      },
    },
  },
  { no: 'D15', name: 'loading', path: signin, with: { [TXN]: 'never' }, shows: /Loading/ },
  { no: 'D15', name: 'failed', path: signin, with: { [TXN]: refused(503, 'cache_unavailable') } },
  { no: 'D15', name: 'offline', path: signin, with: { [TXN]: 'offline' } },

  { no: 'D20', name: 'home', path: '/', signedIn: true },
  {
    no: 'D20',
    name: 'home-devices-unknown',
    path: '/',
    signedIn: true,
    with: {
      [at('/me/sessions')]: {
        json: {
          sessions: [
            session('ses_1', 0, { current: true, ua: '', client: undefined }),
            session('ses_2', 3, { ua: '', client: undefined }),
          ],
        },
      },
    },
  },
  { no: 'D20', name: 'home-good', path: '/', signedIn: true, once: 'phone', with: good },
  {
    ...{ no: 'D20', name: 'home-devices-failed', path: '/', signedIn: true, once: 'phone' },
    with: { [at('/me/sessions')]: refused(503, 'store_unavailable') },
  },
  {
    ...{ no: 'D20', name: 'welcome', path: '/account', signedIn: true },
    with: { '/odin/v1/portal': { json: { home: 'https://app.example/start' } } },
  },
  { no: 'D21', name: 'profile', path: '/account', signedIn: true },
  {
    ...{ no: 'D21', name: 'profile-failed', path: '/account', signedIn: true, once: 'desktop' },
    with: { [at('/me')]: refused(503, 'store_unavailable') },
  },
  {
    ...{ no: 'D21', name: 'profile-sent', path: '/account', signedIn: true, once: 'phone' },
    with: { [at('/me/email')]: none },
    opens: async (page) => {
      await newAddress(page);
      await expect(page.getByText(/Confirm from the mail/)).toBeVisible();
    },
  },
  {
    ...{ no: 'D21', name: 'profile-again', path: '/account', signedIn: true, once: 'desktop' },
    with: { [at('/me/email')]: again },
    opens: async (page) => {
      await newAddress(page);
      await alert(page);
    },
  },
  { no: 'D22', name: 'security', path: '/account/security', signedIn: true },
  { no: 'D22', name: 'security-good', ...security, once: 'desktop', with: good },
  {
    ...{ no: 'D22', name: 'security-loading', ...security, once: 'phone' },
    with: { [at('/me/passkeys')]: 'never', [at('/me/sessions')]: 'never' },
  },
  {
    ...{ no: 'D24', name: 'password', ...security },
    opens: (page) => press(page, 'Change password'),
  },
  {
    ...{ no: 'D25', name: 'authenticator', ...security, with: withoutTotp },
    opens: async (page) => {
      await press(page, 'Set up');
      await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
    },
  },
  {
    ...{ no: 'D26', name: 'last-way', ...security, once: 'desktop' },
    with: { [at('/me/identities/idn_1')]: refused(409, 'last_signin_method') },
    opens: async (page) => {
      await press(page, /^Unlink/);
      await page
        .locator('[role$=dialog]')
        .getByRole('button', { name: /^Unlink/ })
        .click();
      await alert(page);
    },
  },
  { no: 'D29', name: 'keys', path: '/account/keys', signedIn: true },
  {
    ...{ no: 'D29', name: 'keys-none', path: '/account/keys', signedIn: true, once: 'desktop' },
    with: { [at('/me/keys')]: { json: { keys: [] } } },
  },
  {
    ...{ no: 'D61', name: 'language-not-saved', path: '/account', signedIn: true, once: 'desktop' },
    with: { [`PATCH ${at('/me')}`]: refused(503, 'store_unavailable') },
    opens: async (page) => {
      await page.getByRole('combobox').click();
      await page.getByRole('option', { name: 'Deutsch' }).click();
      await alert(page);
    },
  },
  {
    ...{ no: 'D29', name: 'keys-loading', path: '/account/keys', signedIn: true, once: 'desktop' },
    with: { [at('/me/keys')]: 'never' },
  },
  { no: 'D30', name: 'usage', path: '/usage', signedIn: true },
  {
    ...{ no: 'D30', name: 'usage-none', path: '/usage', signedIn: true, once: 'desktop' },
    with: {
      [USAGE]: {
        json: { today: { credits: 0, calls: 0 }, month: { credits: 0, calls: 0 }, ceilings: [] },
      },
    },
  },
  {
    ...{ no: 'D30', name: 'usage-failed', path: '/usage', signedIn: true, once: 'phone' },
    with: { [USAGE]: refused(503, 'meter_unavailable') },
  },
  { no: 'D31', name: 'access', path: '/access', signedIn: true },
  {
    ...{ no: 'D31', name: 'access-unknown', path: '/access', signedIn: true },
    with: {
      [CARD]: refused(404, 'not_found'),
      [`${ACCESS}/requests`]: {
        json: {
          requests: [
            asked('req_1', 'asked', 'You asked why your notes of last week are missing.', {
              ...{ hours: undefined },
            }),
          ],
        },
      },
    },
  },
  {
    ...{ no: 'D31', name: 'access-none', path: '/access', signedIn: true, once: 'desktop' },
    with: {
      [ACCESS]: { json: { records: [], next_cursor: null } },
      [`${ACCESS}/requests`]: { json: { requests: [] } },
    },
  },
  { no: 'D32', name: 'safe', path: '/safe', signedIn: true },
  { no: 'D33', name: 'notes', path: '/safe/notes', signedIn: true },
  { no: 'D33', name: 'files', path: '/safe/files', signedIn: true },
  { no: 'D33', name: 'trash', path: '/safe/trash', signedIn: true },
  { no: 'D34', name: 'file', path: '/safe/notes?file=NOTE', signedIn: true },

  {
    no: 'D52',
    name: 'menu',
    path: '/',
    signedIn: true,
    opens: async (page) => {
      await press(page, /Ada/);
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    no: 'D53',
    name: 'languages',
    path: signin,
    opens: async (page) => {
      await press(page, /^Language/);
      await expect(page.getByRole('menu')).toBeVisible();
    },
  },
  {
    no: 'D54',
    name: 'being-set-up',
    path: '/',
    with: { '/odin/v1/install': { json: { state: 'fresh' } } },
  },
  { no: 'D55', name: 'not-found', path: '/nothing' },
  { no: 'D55', name: 'not-found-signed-in', path: '/nothing', signedIn: true },
  {
    no: 'D56',
    name: 'signin-failed',
    path: '/callback?code=c&state=unknown',
    shows: /did not work/,
  },
  {
    no: 'D57',
    name: 'who-is-here-loading',
    path: '/account',
    signedIn: true,
    with: { '/heimdall/token': 'never' },
    shows: /Loading/,
  },
  { no: 'D57', name: 'who-is-here-known', path: '/account', signedIn: true },
  {
    no: 'D57',
    name: 'who-is-here-no-answer',
    path: '/account',
    signedIn: true,
    with: { '/heimdall/token': 'offline' },
  },
  {
    no: 'D58',
    name: 'framed',
    path: '/another-page',
    with: { '/another-page': { contentType: 'text/html', body: frame } },
    opens: (page) => expect(page.frameLocator('iframe').getByRole('alert')).toBeVisible(),
  },
  {
    no: 'D63',
    name: 'account-failed',
    path: '/account/keys',
    signedIn: true,
    with: { [at('/me/keys')]: refused(503, 'store_unavailable') },
  },
  {
    no: 'D74',
    name: 'end-session-dialog',
    path: '/account/security',
    signedIn: true,
    opens: async (page) => {
      await press(page, /^End/);
      await expect(page.locator('[role$=dialog]')).toBeVisible();
    },
  },
  {
    ...{ no: 'D76', name: 'delete-account-dialog', ...security },
    opens: async (page) => {
      await press(page, 'Delete my account');
      await type(page, /to confirm/, 'ada@example.org');
    },
  },
  {
    ...{ no: 'D78', name: 'new-key-dialog', path: '/account/keys', signedIn: true },
    with: {
      [at('/me/keys')]: {
        json: {
          id: 'key_2',
          name: 'Script',
          // As long as a real one, and no key: the letters say so.
          secret: `odk_made-up_${'not-a-key-'.repeat(6)}`.slice(0, 64),
          keys: [],
        },
      },
    },
    opens: async (page) => {
      await type(page, 'Name of the key', 'Script');
      await press(page, 'Make the key');
      await expect(page.locator('[role$=dialog]')).toBeVisible();
      // One press selects the whole key: it is read then too.
      await page.getByRole('group', { name: 'Key' }).click();
    },
  },
  {
    no: 'D77',
    name: 'revoke-key-dialog',
    path: '/account/keys',
    signedIn: true,
    opens: async (page) => {
      await press(page, /^Revoke/);
      await expect(page.locator('[role$=dialog]')).toBeVisible();
    },
  },
];

export const sizes = [
  ['desktop', 1280, 820],
  ['phone', 390, 800],
] as const;

async function answer(
  route: Route,
  origin: string,
  given: Record<string, Given>,
  store: ReturnType<typeof muninn>,
) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin) return route.abort();
  const mark = markAt(url.pathname);
  if (mark) return route.fulfill({ contentType: 'image/svg+xml', body: mark });
  const one = given[`${request.method()} ${url.pathname}`] ?? given[url.pathname];
  if (one === 'never') return;
  if (one === 'offline') return route.abort('internetdisconnected');
  if (one) return route.fulfill(one);
  if (url.pathname.startsWith('/muninn/')) {
    const said = await store.answer({
      method: request.method(),
      url: url.pathname + url.search,
      headers: await request.allHeaders(),
      body: new Uint8Array(request.postDataBuffer() ?? []),
    });
    const body = typeof said.body === 'string' ? said.body : Buffer.from(said.body ?? []);
    return route.fulfill({ status: said.status, headers: said.headers ?? {}, body });
  }
  if (/^\/(odin|heimdall|huginn|saga)\//.test(url.pathname)) {
    return route.fulfill(refused(404, 'not_found'));
  }
  if (request.isNavigationRequest() && request.frame().parentFrame()) {
    // The server's headers refuse a frame. Without them the page itself has to say it.
    const response = await route.fetch();
    const { 'content-type': contentType = '' } = response.headers();
    return route.fulfill({ response, headers: { 'content-type': contentType } });
  }
  return route.continue();
}

/** Whether a request of the view is left without an answer. */
const waits = (view: View) => Object.values(view.with ?? {}).includes('never');

/** Everything the page asks for is answered for this view and this brand. Returns the opener. */
export async function stage(page: Page, origin: string, view: View, brand: TestBrand) {
  page.setDefaultTimeout(30_000);
  await page.clock.setFixedTime(now);
  await withoutBarRoom(page);
  const store = muninn();
  const note = store.add('work/plan.md', '# Plan\n\nWhat has to be done this week.');
  store.add('work/minutes.md', '# Minutes');
  store.add('photo.png');
  store.trash(store.add('old.txt', 'old').id);
  const given: Record<string, Given> = {
    ...usual,
    '/odin/v1/brand': {
      json: { ...answerOf(brand), ...(view.product && { name: view.product }) },
    },
    ...view.with,
  };
  await page.context().route('**/*', (route) => answer(route, origin, given, store));
  if (view.signedIn) {
    await page.addInitScript(() => {
      window.sessionStorage.setItem('odin.portal.refresh', 'refresh-0');
    });
  }
  return async (theme: 'light' | 'dark', width: number, height: number) => {
    await page.mouse.up();
    if (view.noProof) {
      await page.addInitScript(() => {
        // Later than the search for who is here: a failure before its end is lost (auth/oidc.ts, begin).
        crypto.subtle.digest = () =>
          new Promise((_, reject) => setTimeout(() => reject(new Error('no digest')), 500));
      });
    }
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}${view.path.replace('NOTE', note.id)}`);
    const there = view.shows
      ? page.getByText(view.shows).first()
      : page.getByRole('heading', { level: 1, includeHidden: true }).first();
    await expect(there).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    if (!waits(view)) await page.waitForLoadState('networkidle');
    // Away from what was pressed last, so that nothing looks pointed at.
    await page.mouse.move(0, 0);
    await view.opens?.(page);
    if (!/hover|pressed/.test(view.name)) await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
  };
}

/** States that take the colour of a brand, or stand beside it. */
export const statesOf = (brand: TestBrand): View[] =>
  views
    .filter((view) => /^signin-(wrong|waiting|too-many)$|^main-(hover|pressed)$/.test(view.name))
    .map((view) => ({
      ...view,
      name: `brand-${brand.name.toLowerCase()}-${view.name}`,
      with: { ...signinOf(brand).with, ...view.with },
    }));

/** A dialog with a main button, in the colour of a brand: the codes that are shown once. */
export const dialogOf = (brand: TestBrand): View => ({
  no: 'D23',
  name: `brand-${brand.name.toLowerCase()}-dialog`,
  path: '/account/security',
  signedIn: true,
  with: {
    ...withoutTotp,
    [at('/me/totp/confirm')]: {
      json: { recovery_codes: ['4f7k-29qm', '8c3w-p6tz', 'h5vd-71xn', 'r2jb-94ys'] },
    },
  },
  opens: async (page) => {
    await press(page, 'Set up');
    await type(page, 'Code from your authenticator app', '123456');
    await press(page, 'Confirm');
    await expect(page.getByRole('dialog', { name: 'Recovery codes' })).toBeVisible();
  },
});

/** The first question of the sign-in of a brand, with an address typed. */
export const signinOf = (brand: TestBrand): View => ({
  no: 'D01',
  name: `brand-${brand.name.toLowerCase()}`,
  path: signin,
  with: {
    [TXN]: transaction({
      client: { id: 'cli_app', name: brand.name, redirect_host: hostOf(brand) },
    }),
  },
  opens: (page) => type(page, ADDRESS, 'ada@example.org'),
});
