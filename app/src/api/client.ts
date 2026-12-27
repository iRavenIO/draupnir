// The one client of the API (as the portal's). Only a path of this installation is
// asked, so the access token never leaves the portal's own origin.

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId = '',
    readonly details?: unknown,
    /** Whole seconds of Retry-After; undefined when it is missing or not a number. */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

/** What the client needs of the sign-in. */
export interface Session {
  token(): { value: string; expiresAt: number } | undefined;
  /** Gets new tokens. It throws an ApiError with the code invalid_grant when the session is over. */
  refresh(): Promise<void>;
  /**
   * Forgets the tokens of the tab; the portal then goes to sign-in. `refused` says that even a new
   * token was not accepted: the user is then asked, not signed in silently.
   */
  end(refused?: boolean): void;
}

const EARLY_MS = 30_000;
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let session: Session | undefined;
let renewal: Promise<void> | undefined;

export function connect(next: Session | undefined): void {
  session = next;
  renewal = undefined;
}

/** One renewal at a time: every caller gets the same promise. */
export function renew(): Promise<void> {
  const current = session;
  if (!current) return Promise.reject(new ApiError(401, 'missing_credentials', 'Not signed in.'));
  if (!renewal) {
    const mine: Promise<void> = current
      .refresh()
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === 'invalid_grant') current.end();
        throw error;
      })
      .finally(() => {
        if (renewal === mine) renewal = undefined;
      });
    renewal = mine;
  }
  return renewal;
}

// The request stops waiting when it is aborted; the renewal itself goes on for the others.
function unlessAborted(work: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function renewEarly(signal: AbortSignal | undefined): Promise<void> {
  const token = session?.token();
  if (!token || token.expiresAt - Date.now() > EARLY_MS) return;
  try {
    await unlessAborted(renew(), signal);
  } catch (error) {
    signal?.throwIfAborted();
    const ended = error instanceof ApiError && error.code === 'invalid_grant';
    // A token that has not ended yet still works while Heimdall does not answer.
    if (ended || token.expiresAt <= Date.now()) throw error;
  }
}

function address(path: string, query: Record<string, unknown> | undefined): URL {
  const origin = window.location.origin;
  const url = new URL(path, origin);
  if (!path.startsWith('/') || path.includes('\\') || url.origin !== origin) {
    throw new TypeError('api: the path is not a path of this installation.');
  }
  for (const [name, value] of Object.entries(query ?? {})) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one !== undefined && one !== null) url.searchParams.append(name, String(one));
    }
  }
  return url;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

async function failure(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => undefined);
  const error = record(record(body)?.error);
  const header = response.headers.get('odin-request-id') ?? '';
  const after = response.headers.get('retry-after') ?? '';
  const wait = /^\d{1,9}$/.test(after) ? Number(after) : undefined;
  const { code, message, request_id: id, details } = error ?? {};
  if (typeof code !== 'string' || typeof message !== 'string') {
    const words = `The server answered with status ${response.status}.`;
    return new ApiError(response.status, 'internal', words, header, undefined, wait);
  }
  return new ApiError(
    response.status,
    code,
    message,
    typeof id === 'string' ? id : header,
    details,
    wait,
  );
}

export interface ApiOptions {
  query?: Record<string, unknown> | undefined;
  body?: unknown;
  /** Bytes in place of a body in JSON. Their type is the one they carry themselves. */
  raw?: Blob | FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal | undefined;
  idempotencyKey?: string | undefined;
  /**
   * For the routes of signing in, which go by cookies: no token is sent, and a 401 there (a wrong
   * password) neither renews nor ends the session of the tab.
   */
  anonymous?: boolean;
  /** The answer as it is, for a file the person saves. */
  blob?: boolean;
}

/**
 * A 401 about a password or a code that the person gave, and not about the token: the session
 * stands, and the request is not sent a second time.
 */
async function wrongProof(response: Response): Promise<boolean> {
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => undefined);
  return record(record(body)?.error)?.code === 'invalid_credentials';
}

export async function api<T>(method: string, path: string, opts: ApiOptions = {}): Promise<T> {
  const { signal, body } = opts;
  const url = address(path, opts.query);
  const headers = new Headers({ Accept: 'application/json', ...opts.headers });
  const sent = opts.raw ?? (body === undefined ? undefined : JSON.stringify(body));
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (WRITES.has(method)) {
    headers.set('Idempotency-Key', opts.idempotencyKey ?? crypto.randomUUID());
  }
  const send = async (token: string | undefined): Promise<Response> => {
    signal?.throwIfAborted();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    try {
      const answer = await fetch(url, {
        method,
        headers,
        // A redirect could take the request to another address.
        redirect: 'error',
        ...(sent === undefined ? {} : { body: sent }),
        ...(signal ? { signal } : {}),
      });
      return answer;
    } catch {
      signal?.throwIfAborted();
      throw new ApiError(0, 'internal', 'The server did not answer.');
    }
  };

  if (!opts.anonymous) await renewEarly(signal);
  const used = opts.anonymous ? undefined : session?.token()?.value;
  let response = await send(used);
  if (response.status === 401 && used && !(await wrongProof(response))) {
    // Another request may have renewed since this one was sent.
    if (session?.token()?.value === used) await unlessAborted(renew(), signal);
    signal?.throwIfAborted();
    const next = session?.token()?.value;
    if (next) {
      response = await send(next);
      if (response.status === 401) session?.end(true);
    }
  }
  if (!response.ok) throw await failure(response);
  if (response.status === 204) return undefined as T;
  try {
    // A file that breaks off in the middle is no file: it fails here as an answer that is no JSON.
    return (await (opts.blob ? response.blob() : response.json())) as T;
  } catch {
    signal?.throwIfAborted();
    const id = response.headers.get('odin-request-id') ?? '';
    throw new ApiError(response.status, 'internal', 'The answer could not be read.', id);
  }
}
