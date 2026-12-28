// The checks on what the server answers during a sign-in. Nothing is taken without a look at it.
import { api, ApiError } from '../../api/client';
import type { components } from '../../api/generated/heimdall';
import { isRecord, textOf } from '../../api/read';

export type Provider = components['schemas']['Transaction']['ways']['providers'][number];
// The pinned description may be older than a state that a page here knows.
export type Transaction = Omit<components['schemas']['Transaction'], 'state'> & {
  state: (typeof STATES)[number];
};

export const BASE = '/heimdall/v1';

/** An id as it may stand in a path or in an address. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value);

export const expired = () => new ApiError(410, 'transaction_expired', 'The sign-in has expired.');

/** Our own refusal of a transaction: the page of an expired sign-in, and nothing more is sent. */
export class Refused extends ApiError {
  constructor() {
    super(410, 'transaction_expired', 'This sign-in cannot be finished here.');
  }
}
const unreadable = () => new ApiError(200, 'internal', 'The answer could not be read.');
/** Heimdall is newer than these pages and asks for a step that they do not have. */
export const UNKNOWN_STATE = 'unknown_state';

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];

const STATES = [
  'first_factor',
  'second_factor',
  'new_password',
  'verify_email',
  'consent',
  'ready',
] as const;

// A host with its port, or the scheme of an application's own address: printable ASCII, and no longer
// than a host can be. Anything else counts as not told; a shortened host could hide whose it is.
const HOST = /^[!-~]{1,260}$/;
const returnHost = (value: unknown) => {
  const host = textOf(value);
  return HOST.test(host) ? { redirect_host: host } : {};
};

/**
 * The body of a transaction, looked at before it is taken. A `mode` other than `oidc` counts as an expired sign-in, because whoever began a direct one could finish it.
 */
export function readTransaction(body: unknown, id: string): Transaction {
  if (!isRecord(body)) throw unreadable();
  if (body['mode'] !== 'oidc') throw new Refused();
  const state = STATES.find((one) => one === body['state']);
  const ways = body['ways'];
  const client = body['client'];
  const registration = textOf(body['registration']);
  if (body['transaction'] !== id || !isRecord(ways) || !isRecord(client)) throw unreadable();
  if (!state) {
    throw textOf(body['state'])
      ? new ApiError(200, UNKNOWN_STATE, 'The state of the sign-in is not known here.')
      : unreadable();
  }
  const providers = Array.isArray(ways['providers']) ? ways['providers'] : [];
  return {
    transaction: id,
    mode: 'oidc',
    state,
    ways: {
      password: ways['password'] === true,
      email_code: ways['email_code'] === true,
      passkey: ways['passkey'] === true,
      providers: providers.flatMap((one: unknown) =>
        isRecord(one) && isId(one['id'])
          ? [{ id: one['id'], name: textOf(one['name']), kind: textOf(one['kind']) }]
          : [],
      ),
    },
    client: {
      id: textOf(client['id']),
      name: textOf(client['name']),
      ...returnHost(client['redirect_host']),
    },
    registration: registration === 'open' || registration === 'invite' ? registration : 'closed',
    scopes: strings(body['scopes']),
  };
}

export const getTransaction = async (id: string) =>
  readTransaction(
    await api<unknown>('GET', `${BASE}/signin/transaction/${id}`, { anonymous: true }),
    id,
  );

export const post = (path: string, body: Record<string, unknown>) =>
  api<unknown>('POST', `${BASE}${path}`, { body, anonymous: true });

// An application's own scheme, as Heimdall takes it: with a dot in it, and then one path.
const PRIVATE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:\/(?!\/)/;

/** The address to return to: https, http on this machine, or an application's own scheme. */
export function safeRedirect(value: unknown): string | undefined {
  // Printable ASCII only: a browser drops some characters before it reads the scheme.
  if (typeof value !== 'string' || !/^[!-~]+$/.test(value)) return undefined;
  if (PRIVATE.test(value)) return value;
  if (!/^https?:\/\//.test(value)) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.username || url.password) return undefined;
  const here = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return url.protocol === 'https:' || here ? value : undefined;
}

const PAGES: Record<Transaction['state'], string> = {
  first_factor: '/signin',
  second_factor: '/signin/second',
  new_password: '/signin/new-password',
  verify_email: '/verify',
  consent: '/consent',
  ready: '/signin',
};

export const pageOf = (body: Transaction) => `${PAGES[body.state]}?txn=${body.transaction}`;

export const fits = (body: Transaction, path: string) =>
  path === PAGES[body.state] || (body.state === 'first_factor' && path === '/register');
