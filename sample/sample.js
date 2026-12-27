/* global document, window, location, history, sessionStorage, fetch, crypto, btoa, TextEncoder, URLSearchParams, FormData */
// A front end in place of the portal: signing in with a password or a mailed code, who is signed in and
// where, and signing out. Every route it calls is in docs/own-front-end.md. The server makes every
// decision; this script asks, sends and shows.

// The client of the front end at "/". Heimdall knows its return address: /callback at this origin.
const CLIENT = 'cli_draupnir';
const CALLBACK = `${location.origin}/callback`;
const V1 = '/heimdall/v1';
const PENDING = 'sample.signin';

const at = (id) => document.getElementById(id);

/** An element with its words. Words of the server go in as text and never as markup. */
function make(tag, words = '', attributes = {}) {
  const made = document.createElement(tag);
  made.textContent = words;
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  return made;
}

function show(title, ...parts) {
  at('title').textContent = title;
  at('fault').textContent = '';
  at('page').replaceChildren(...parts);
  at('title').focus();
}

// The words for what the server refuses. A wrong address and a wrong password have one answer.
const WORDS = {
  invalid_credentials: 'The address, the password or the code is wrong.',
  transaction_expired: 'This sign-in has ended. Begin again.',
  rate_limited: 'Too many tries. Wait a little and try again.',
  forbidden: 'This is not possible here.',
};

class Refused extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** One call. A failure has the code of the server, or none where there is no answer. */
async function call(method, path, { body, token } = {}) {
  const response = await fetch(path, {
    method,
    cache: 'no-store',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return undefined;
  const answer = await response.json().catch(() => undefined);
  if (!response.ok) throw new Refused(answer?.error?.code);
  return answer;
}

function fail(error) {
  at('fault').textContent = WORDS[error?.code] ?? 'Something went wrong. Try again.';
  if (error?.code === 'transaction_expired') at('page').replaceChildren(again());
}

function button(words, press) {
  const made = make('button', words, { type: 'button' });
  made.addEventListener('click', () => {
    made.disabled = true;
    at('fault').textContent = '';
    press()
      .catch(fail)
      .finally(() => (made.disabled = false));
  });
  return made;
}
const again = () => button('Sign in', signIn);

function form(send, words, ...fields) {
  const made = make('form');
  for (const [label, name, attributes] of fields) {
    const line = make('label', label);
    line.append(make('input', '', { name, required: '', ...attributes }));
    made.append(line);
  }
  const go = make('button', words, { type: 'submit' });
  made.append(go);
  made.addEventListener('submit', (event) => {
    event.preventDefault();
    at('fault').textContent = '';
    go.disabled = true;
    send(Object.fromEntries(new FormData(made)))
      .catch(fail)
      .finally(() => {
        go.disabled = false;
        // A password and a code are not kept, whatever the answer.
        for (const one of made.querySelectorAll('[type=password], [name=code]')) one.value = '';
      });
  });
  return made;
}

// 1. The brand: read before anything else, and only what can be used is used.
async function brand() {
  const read = await call('GET', '/odin/v1/brand').catch(() => undefined);
  const name = typeof read?.name === 'string' && read.name.trim() ? read.name.trim() : 'Odin';
  document.title = name;
  at('brand').textContent = name;
  if (/^#[0-9a-f]{6}$/i.test(read?.color)) {
    document.documentElement.style.setProperty('--brand', read.color);
  }
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const logo = (dark && read?.logo_dark_url) || read?.logo_url;
  if (/^(https:\/\/|\/(?![/\\]))/.test(logo)) {
    at('brand').prepend(make('img', '', { src: logo, alt: '' }));
  }
}

// 2. The start of a sign-in: a proof that only this tab holds (PKCE), then Heimdall.
const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

async function signIn() {
  const pending = { state: random(), verifier: random() };
  sessionStorage.setItem(PENDING, JSON.stringify(pending));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT,
    redirect_uri: CALLBACK,
    scope: 'openid profile email offline_access',
    state: pending.state,
    code_challenge: base64url(new Uint8Array(hash)),
    code_challenge_method: 'S256',
  });
  location.assign(`/heimdall/authorize?${query}`);
}

// 3. The steps. Heimdall says in which state the sign-in is and which ways are on.
async function signInPage() {
  const id = new URLSearchParams(location.search).get('txn') ?? '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return start();
  await step(await call('GET', `${V1}/signin/transaction/${id}`));
}

async function step(now) {
  // One of an application with its own screens belongs to that program and not to a page.
  if (now.mode !== 'oidc') throw new Refused('transaction_expired');
  if (now.state === 'ready') return finish(now.transaction);
  if (now.state !== 'first_factor') {
    return show('One more step', make('p', 'This sample has no page for this step.'));
  }
  const { transaction, ways, client } = now;
  const address = ['Email', 'email', { type: 'email', autocomplete: 'username' }];
  const parts = [];
  if (ways.password) {
    const send = async ({ email, password }) => {
      const body = { transaction, email, password };
      await step(await call('POST', `${V1}/signin/password`, { body }));
    };
    const secret = { type: 'password', autocomplete: 'current-password' };
    parts.push(form(send, 'Sign in', address, ['Password', 'password', secret]));
  }
  if (ways.email_code) {
    const send = async ({ email }) => {
      await call('POST', `${V1}/signin/email-code/send`, { body: { transaction, email } });
      codePage(transaction);
    };
    parts.push(form(send, 'Mail me a code', address));
  }
  if (!parts.length) parts.push(make('p', 'This sample has no page for the ways that are on.'));
  show(`Sign in to ${client.name}`, ...parts);
}

function codePage(transaction) {
  const send = async ({ code }) =>
    step(await call('POST', `${V1}/signin/email-code/verify`, { body: { transaction, code } }));
  const digits = { inputmode: 'numeric', autocomplete: 'one-time-code' };
  show(
    'Enter the code',
    // Heimdall does not say whether it knows the address, so this does not either.
    make('p', 'If the address can sign in, a mail with a code is on its way.'),
    form(send, 'Sign in', ['Code from the mail', 'code', digits]),
  );
}

/** The address Heimdall gives: https, this machine, or the scheme of an app with a dot in it. */
function safe(to) {
  if (typeof to !== 'string' || !/^[!-~]+$/.test(to)) return false;
  if (/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:\/(?!\/)/.test(to)) return true;
  if (!/^https?:\/\//.test(to)) return false;
  try {
    const url = new URL(to);
    const here = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return !url.username && !url.password && (url.protocol === 'https:' || here);
  } catch {
    return false;
  }
}

async function finish(transaction) {
  const { redirect_to: to } = await call('POST', `${V1}/signin/finish`, { body: { transaction } });
  if (!safe(to)) throw new Refused();
  location.replace(to);
}

// 4. The return. The tokens stay in memory: a reload asks Heimdall again, and its cookie answers.
async function callback() {
  const query = new URLSearchParams(location.search);
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null');
  sessionStorage.removeItem(PENDING);
  // The code is in the address, so the address goes first.
  history.replaceState(null, '', '/');
  await start();
  if (!pending || query.get('state') !== pending.state || !query.get('code')) {
    throw new Refused(query.get('error') === 'access_denied' ? 'forbidden' : undefined);
  }
  const response = await fetch('/heimdall/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CLIENT,
      redirect_uri: CALLBACK,
      code: query.get('code'),
      code_verifier: pending.verifier,
    }),
  });
  if (!response.ok) throw new Refused();
  await account(await response.json());
}

// 5. The account.
async function account({ access_token: token, refresh_token: refresh }) {
  const [me, { sessions }] = await Promise.all([
    call('GET', `${V1}/me`, { token }),
    call('GET', `${V1}/me/sessions`, { token }),
  ]);
  const list = make('ul');
  for (const one of sessions) {
    list.append(make('li', `${one.ua}, ${one.client.name}${one.current ? ', this session' : ''}`));
  }
  show(
    me.display_name || me.email,
    make('p', me.email),
    make('h2', 'Where you are signed in'),
    list,
    button('Sign out', () => signOut(refresh)),
  );
}

async function signOut(refresh) {
  // The session of this tab, then the sign-in that the browser holds.
  if (refresh) {
    const body = new URLSearchParams({ token: refresh, client_id: CLIENT });
    await fetch('/heimdall/revoke', { method: 'POST', body }).catch(() => undefined);
  }
  location.assign(`/heimdall/logout?client_id=${CLIENT}`);
}

const start = async () => show('Your account', again());
const PAGES = {
  '/': start,
  '/signin': signInPage,
  '/callback': callback,
  '/signed-out': async () => show('You are signed out', again()),
  '/error': async () => {
    await start();
    throw new Refused(new URLSearchParams(location.search).get('code'));
  },
};
const missing = async () => show('Page not found', make('p', 'This sample does not have it.'));

await brand();
await (PAGES[location.pathname] ?? missing)().catch(fail);
