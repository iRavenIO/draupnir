// The transaction of the address: it is loaded, it decides which page is shown, and every step's
// answer goes through here.
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

import { ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import { useMemory, type Memory } from './memory';
import {
  expired,
  fits,
  getTransaction,
  pageOf,
  post,
  readTransaction,
  safeRedirect,
  UNKNOWN_STATE,
  type Transaction,
} from './transaction';

export const EXPIRED = '/error?code=transaction_expired';

// Kept in the tab, so that a reload while finish is on its way does not send it a second time.
const mark = (txn: string) => `odin.portal.finish.${txn}`;

export function load(memory: Memory, txn: string): Promise<Transaction> {
  let work = memory.loading.get(txn);
  if (!work) {
    work = getTransaction(txn)
      .then((body) => {
        memory.bodies.set(txn, body);
        return body;
      })
      .finally(() => memory.loading.delete(txn));
    memory.loading.set(txn, work);
  }
  return work;
}

export function useTransaction() {
  const memory = useMemory();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [search] = useSearchParams();
  const raw = search.get('txn');
  const txn = raw && /^[A-Za-z0-9_-]+$/.test(raw) ? raw : undefined;
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  const [, setVersion] = useState(0);
  const [failure, setFailure] = useState<ApiError>();
  const [attempt, setAttempt] = useState(0);
  const body = txn ? memory.bodies.get(txn) : undefined;

  const go = useCallback((to: string) => void navigate(to, { replace: true }), [navigate]);

  /** A refusal of the whole transaction leaves the page; the rest is for the caller. */
  const refused = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === 'transaction_expired') {
        if (txn) memory.bodies.delete(txn);
        go(EXPIRED);
        return true;
      }
      return false;
    },
    [memory, txn, go],
  );

  const fail = useCallback(
    (error: unknown) => {
      if (refused(error)) return;
      setFailure(error instanceof ApiError ? error : new ApiError(0, 'internal', ''));
    },
    [refused],
  );

  const leave = useCallback(
    (to: unknown) => {
      const url = safeRedirect(to);
      if (url) memory.leave(url);
      else go('/error?code=internal_error');
    },
    [memory, go],
  );

  useEffect(() => {
    if (!txn) return go('/');
    if (!memory.bodies.has(txn)) {
      load(memory, txn).then(() => setVersion((one) => one + 1), fail);
    }
  }, [memory, txn, attempt, go, fail]);

  useEffect(() => {
    if (!body) return;
    if (body.state !== 'ready') {
      const invitation = memory.invitation;
      if (invitation?.txn === body.transaction && !invitation.opened && path === '/signin') {
        invitation.opened = true;
        // A state that registration does not fit leaves that page again at once.
        return go(`/register?txn=${body.transaction}`);
      }
      if (!fits(body, path)) go(pageOf(body));
      return;
    }
    const id = body.transaction;
    if (memory.finishing.has(id)) return;
    if (window.sessionStorage.getItem(mark(id))) return go(EXPIRED);
    memory.finishing.add(id);
    window.sessionStorage.setItem(mark(id), '1');
    post('/signin/finish', { transaction: id }).then(
      (answer) => leave(isRecord(answer) ? answer['redirect_to'] : undefined),
      (error: unknown) => {
        // It may be tried again: a second finish of a finished one only answers "expired".
        window.sessionStorage.removeItem(mark(id));
        fail(error);
      },
    );
  }, [body, path, memory, attempt, go, fail, leave]);

  /** One step: its answer is the next state, or the way out. It throws what the page has to say. */
  const step = async (call: () => Promise<unknown>) => {
    if (!txn) throw expired();
    try {
      const answer = await call();
      // 204: done, and the state is the same.
      if (answer === undefined) return;
      if (isRecord(answer) && 'redirect_to' in answer) return leave(answer['redirect_to']);
      memory.bodies.set(txn, readTransaction(answer, txn));
      setVersion((one) => one + 1);
    } catch (error) {
      if (refused(error)) return;
      // The transaction is further than this page: ask where it is.
      if (error instanceof ApiError && error.code === 'version_conflict') {
        memory.bodies.delete(txn);
        setAttempt((one) => one + 1);
        return;
      }
      // The step is done, and these pages lack the next one: the form has nothing left to send.
      if (error instanceof ApiError && error.code === UNKNOWN_STATE) {
        memory.bodies.delete(txn);
        return setFailure(error);
      }
      throw error;
    }
  };

  const retry = () => {
    setFailure(undefined);
    if (txn) memory.finishing.delete(txn);
    setAttempt((one) => one + 1);
  };

  // Nothing of a page is shown before its transaction is known and belongs to it.
  // Nor a page that an invitation is about to leave.
  const invited =
    path === '/signin' &&
    body?.state === 'first_factor' &&
    memory.invitation?.txn === txn &&
    memory.invitation?.opened === false;
  const shown = body && body.state !== 'ready' && fits(body, path) && !invited ? body : undefined;
  return { body: shown, failure, step, retry };
}
