// What the pages of signing in keep while the tab shows them. It lives in memory only: after a
// reload it is gone.
import { createContext, useContext } from 'react';

import { isId, type Transaction } from './transaction';

export interface Secrets {
  /** The page the token came with; no other page may use it. */
  path: string;
  token: string | undefined;
  invite: string | undefined;
}

/** An invitation and the one transaction it may be used for. */
export interface Invitation {
  txn: string;
  token: string;
  /** Whether the page of registration has been opened for it. */
  opened: boolean;
}

// Where the token of an invitation waits while the browser goes to begin a sign-in.
const INVITE_KEY = 'odin.portal.invite';
// 32 random bytes or more, as base64url or hex.
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;

export function keepInvite(token: string): boolean {
  if (!TOKEN.test(token)) return false;
  window.sessionStorage.setItem(INVITE_KEY, token);
  return true;
}

/**
 * A stored token is gone with the first load that follows, whatever that load is. It is used only
 * when the load is the return to `/signin?txn=`.
 */
function takeInvitation(secrets: Secrets): Invitation | undefined {
  const stored = window.sessionStorage.getItem(INVITE_KEY) ?? '';
  window.sessionStorage.removeItem(INVITE_KEY);
  const txn = new URLSearchParams(window.location.search).get('txn');
  if (!isId(txn)) return undefined;
  if (secrets.path === '/register' && secrets.invite) {
    return { txn, token: secrets.invite, opened: true };
  }
  if (secrets.path !== '/signin' || !TOKEN.test(stored)) return undefined;
  return { txn, token: stored, opened: false };
}

export interface Memory {
  secrets: Secrets;
  invitation: Invitation | undefined;
  /** The latest body of each transaction. */
  bodies: Map<string, Transaction>;
  loading: Map<string, Promise<Transaction>>;
  /** Transactions for which finish is on its way or done. */
  finishing: Set<string>;
  /** The one verification of a token. */
  verifying: Promise<unknown> | undefined;
  /** The address as it was typed, for the next question and the way back. No request carries it alone. */
  address: string;
  /** Whether a page has been shown, so that a later one is a change of page. */
  shown: boolean;
  leave: (url: string) => void;
}

/**
 * Takes `token` and `invite` out of the address and out of the present entry of the history, then
 * sets the referrer policy of the installation. Until then the page's
 * own `no-referrer` holds.
 */
function takeSecrets(): Secrets {
  const url = new URL(window.location.href);
  const token = url.searchParams.get('token') ?? undefined;
  const invite = url.searchParams.get('invite') ?? undefined;
  if (url.searchParams.has('token') || url.searchParams.has('invite')) {
    url.searchParams.delete('token');
    url.searchParams.delete('invite');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  const meta = document.createElement('meta');
  meta.name = 'referrer';
  meta.content = 'same-origin';
  document.head.append(meta);
  return { path: url.pathname.toLowerCase().replace(/\/+$/, ''), token, invite };
}

export function createMemory(leave: (url: string) => void): Memory {
  const secrets = takeSecrets();
  return {
    secrets,
    invitation: takeInvitation(secrets),
    bodies: new Map(),
    loading: new Map(),
    finishing: new Set(),
    verifying: undefined,
    address: '',
    shown: false,
    leave,
  };
}

export const MemoryContext = createContext<Memory | null>(null);

export function useMemory(): Memory {
  const memory = useContext(MemoryContext);
  if (!memory) throw new Error('The pages of signing in need their memory.');
  return memory;
}
