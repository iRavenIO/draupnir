// Sign-in with oidc-client-ts, as the console's. The access token lives in memory
// only. sessionStorage holds the refresh token and, between the redirect and the callback, the
// state of the sign-in with its code verifier. Nothing is written to localStorage.

import { ErrorResponse, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import type { StateStore, User } from 'oidc-client-ts';

import { ApiError, connect, renew } from '../api/client';
import type { Session } from '../api/client';
import { claimTab } from './tab';
import type { Locks } from './tab';

// Not the console's key: both live at one origin, and a token belongs to one client.
export const REFRESH_KEY = 'odin.portal.refresh';
const CALLBACK = '/callback';
const HOME = '/';

export interface Identity {
  id: string;
  name: string;
  email: string;
}

export type AuthState =
  | { status: 'loading'; error?: ApiError }
  | { status: 'signed_out' }
  | { status: 'signed_in'; user: Identity };

/** The path if it is one of this installation, else the first page. */
export function portalPath(path: unknown, origin = window.location.origin): string {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return HOME;
  // A browser reads a backslash as a slash and drops tabs and line ends.
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return HOME;
  const url = new URL(path, origin);
  if (url.origin !== origin || !url.pathname.startsWith(HOME)) return HOME;
  if (/%5c|%2f/i.test(url.pathname) || url.pathname === CALLBACK) return HOME;
  return url.pathname + url.search + url.hash;
}

function claims(token: string): Record<string, unknown> {
  try {
    const part = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export interface AuthOptions {
  /** Leaves the page for another address. */
  go?: (url: string) => void;
  locks?: Locks | undefined;
}

export function createAuth({
  go = (url: string) => window.location.assign(url),
  locks = globalThis.navigator?.locks,
}: AuthOptions = {}) {
  const origin = window.location.origin;
  const storage = window.sessionStorage;
  const authority = `${origin}/heimdall`;

  let access: { value: string; expiresAt: number } | undefined;
  let identity: Identity | undefined;
  let state: AuthState = { status: 'loading' };
  let ended = false;
  let leaving = false;
  let ask = false;
  let inFlight: Promise<unknown> = Promise.resolve();
  let starting: Promise<void> | undefined;
  let signingIn: Promise<void> | undefined;
  let claimed: Promise<void> | undefined;
  /** A sign-in did not get under way. Said until a new try begins, whatever else ends meanwhile. */
  let failed = false;
  const listeners = new Set<() => void>();

  const set = (next: AuthState) => {
    if (failed) return;
    state = next;
    for (const listener of listeners) listener();
  };

  // Of all that the library would keep about a user, only the refresh token is written.
  const userStore: StateStore = {
    set: async (_key, value) => {
      const token = text((JSON.parse(value) as { refresh_token?: unknown }).refresh_token);
      if (token && !ended) storage.setItem(REFRESH_KEY, token);
      else storage.removeItem(REFRESH_KEY);
    },
    get: async () => {
      const token = storage.getItem(REFRESH_KEY);
      return token ? JSON.stringify({ refresh_token: token }) : null;
    },
    remove: async () => {
      storage.removeItem(REFRESH_KEY);
      return null;
    },
    getAllKeys: async () => [],
  };

  const manager = new UserManager(
    {
      authority,
      // Given here, so that nothing is fetched before the first redirect.
      metadata: {
        issuer: authority,
        authorization_endpoint: `${authority}/authorize`,
        token_endpoint: `${authority}/token`,
        revocation_endpoint: `${authority}/revoke`,
      },
      client_id: 'cli_draupnir',
      redirect_uri: origin + CALLBACK,
      post_logout_redirect_uri: origin + HOME,
      response_type: 'code',
      scope: 'openid profile email offline_access',
      automaticSilentRenew: false,
      userStore,
      // Its default is localStorage.
      stateStore: new WebStorageStateStore({ store: storage }),
      // A request given up too early may already have used the token.
      silentRequestTimeoutInSeconds: 30,
      requestTimeoutInSeconds: 30,
    },
    {
      prepare: async () => ({
        navigate: async ({ url }) => {
          go(url);
          return { url };
        },
        close: () => {},
      }),
      callback: async () => {},
    },
  );

  const end = (refused = false) => {
    ended = true;
    ask ||= refused;
    access = undefined;
    identity = undefined;
    storage.removeItem(REFRESH_KEY);
    if (!leaving) set({ status: 'signed_out' });
  };

  const adopt = (user: User) => {
    if (ended) return;
    const value = user.access_token;
    const { sub } = claims(value);
    access = { value, expiresAt: Date.now() + (user.expires_in ?? 0) * 1000 };
    // A renewal brings no identity token, so the name and the address are those of the sign-in.
    const before = identity?.id === sub ? identity : undefined;
    identity = {
      id: text(sub),
      name: text(user.profile?.name) || (before?.name ?? ''),
      email: text(user.profile?.email) || (before?.email ?? ''),
    };
    if (leaving) return;
    set({ status: 'signed_in', user: identity });
  };

  // The library's errors can hold the request, and with it the refresh token. None leaves here.
  const translate = (error: unknown): ApiError => {
    if (error instanceof ApiError) return error;
    if (error instanceof ErrorResponse) {
      const code: unknown = error.error;
      if (code === 'invalid_grant') {
        return new ApiError(401, 'invalid_grant', 'The session has ended.');
      }
      // The usual form, made before the route is reached (rate limit).
      const usual = code as { code?: unknown; message?: unknown; request_id?: unknown } | null;
      if (typeof usual?.code === 'string') {
        return new ApiError(0, usual.code, text(usual.message), text(usual.request_id));
      }
    }
    return new ApiError(0, 'internal', 'Heimdall did not answer.');
  };

  const refresh = async () => {
    if (leaving || ended || !storage.getItem(REFRESH_KEY)) {
      throw new ApiError(401, 'invalid_grant', 'The session has ended.');
    }
    const work = (async () => {
      try {
        const user = await manager.signinSilent();
        if (!user) throw new ApiError(401, 'invalid_grant', 'The session has ended.');
        adopt(user);
      } catch (error) {
        throw translate(error);
      }
    })();
    inFlight = work.catch(() => {});
    return work;
  };

  const session: Session = { token: () => access, refresh, end };
  connect(session);

  // The router does not see replaceState by itself: it would go on showing the page of /callback.
  const show = (path: string) => {
    window.history.replaceState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const begin = async () => {
    failed = false;
    set({ status: 'loading' });
    try {
      // Once for the page: asked again, the tab would take its own lock for that of another tab.
      claimed ??= claimTab(storage, locks, () => storage.removeItem(REFRESH_KEY));
      await claimed;
      if (window.location.pathname === CALLBACK) {
        const callback = window.location.href;
        window.history.replaceState(null, '', HOME);
        ended = false;
        const user = await manager.signinRedirectCallback(callback).catch((error: unknown) => {
          // A page that says so and offers another try.
          show('/account');
          throw error;
        });
        show(portalPath(user.state));
        adopt(user);
      } else if (storage.getItem(REFRESH_KEY)) {
        await renew();
      } else {
        set({ status: 'signed_out' });
      }
    } catch (error) {
      // invalid_grant at a renewal has ended the session already.
      if (ended) return;
      starting = undefined;
      set({ status: 'loading', error: translate(error) });
    }
  };

  return {
    session,
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Finds out who is here. Safe to call more than once; after a failure it tries again. */
    start: () => (starting ??= begin()),
    /** `login` asks for the sign-in page even from a browser that is signed in. */
    signIn: (path: string, { login = false } = {}) => {
      if (signingIn) return signingIn;
      if (failed) {
        failed = false;
        set({ status: 'loading' });
      }
      return (signingIn = manager
        .signinRedirect({
          state: portalPath(path),
          // Heimdall's own cookie would bring the user back at once, to be refused again without end.
          ...((ask || login) && { prompt: 'login' }),
        })
        .catch((error) => {
          signingIn = undefined;
          // So that `start` tries again.
          starting = undefined;
          set({ status: 'loading', error: translate(error) });
          failed = true;
        }));
    },
    signOut: async () => {
      leaving = true;
      failed = false;
      set({ status: 'loading' });
      // A renewal on its way brings the token that has to be revoked.
      await inFlight;
      try {
        await manager.revokeTokens(['refresh_token']);
      } catch {
        // The tab is cleared whether or not Heimdall answers.
      }
      end();
      // Heimdall's own cookie has to go too, or the portal's first page would sign the user in again.
      const out = new URL(`${authority}/logout`);
      out.searchParams.set('client_id', manager.settings.client_id);
      out.searchParams.set('post_logout_redirect_uri', origin + HOME);
      go(out.href);
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
