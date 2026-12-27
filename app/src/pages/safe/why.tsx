// What the pages of the safe share: reading, writing once at a time, and the words of a refusal.
import { Button, ErrorState } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import { reasonOf } from '../account/common';
import { useWait } from '../signin/shared';

export const asError = (error: unknown) =>
  error instanceof ApiError ? error : new ApiError(0, 'internal', '');

/** The file and its newest version that a version_conflict names. */
export function clashOf(error: unknown): { file: string; version: number } | undefined {
  if (!(error instanceof ApiError) || error.code !== 'version_conflict') return undefined;
  const { file, version } = isRecord(error.details) ? error.details : {};
  return {
    file: typeof file === 'string' ? file : '',
    version: typeof version === 'number' ? version : 0,
  };
}

export interface Read<T> {
  value?: T;
  error?: ApiError;
  reload: () => void;
}

/**
 * Reads once for each key, and again on `reload`. The answer lives in this part of the page and ends
 * with it: nothing of a person's files is kept in a cache. No key: nothing is read.
 */
export function useRead<T>(
  key: string | undefined,
  work: (signal: AbortSignal) => Promise<T>,
): Read<T> {
  const [state, setState] = useState<{ of: string; value?: T; error?: ApiError }>();
  const [turn, setTurn] = useState(0);
  const of = `${turn} ${key}`;
  useEffect(() => {
    if (key === undefined) return;
    const ends = new AbortController();
    work(ends.signal).then(
      (value) => !ends.signal.aborted && setState({ of, value }),
      (error: unknown) => !ends.signal.aborted && setState({ of, error: asError(error) }),
    );
    return () => ends.abort();
    // The key says all that the work depends on.
  }, [of]);
  // An answer to another question is not shown, not even for a moment.
  const { value, error } = state?.of === of ? state : {};
  return {
    ...(value !== undefined && { value }),
    ...(error && { error }),
    reload: () => setTurn((n) => n + 1),
  };
}

/**
 * One write at a time: a second press while one is on its way does nothing. The same write that is
 * sent again after an answer that did not come has the same key, so it is done once.
 */
export function useWrite() {
  const [state, setState] = useState<{ busy: boolean; error?: ApiError }>({ busy: false });
  const running = useRef(false);
  const sent = useRef({ of: '', key: '' });
  const write = async (of: string, work: (key: string) => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setState({ busy: true });
    if (sent.current.of !== of) sent.current = { of, key: crypto.randomUUID() };
    try {
      await work(sent.current.key);
      // The same act later is another one.
      sent.current = { of: '', key: '' };
      setState({ busy: false });
    } catch (error) {
      setState({ busy: false, error: asError(error) });
    } finally {
      running.current = false;
    }
  };
  return { ...state, write, clear: () => setState({ busy: false }) };
}

/**
 * The words of a refusal, as a key. After a write that has no clear answer nobody here knows
 * whether it was done: the server can fail after it has committed.
 */
function keyOf(error: ApiError, write: boolean, known: (key: string) => boolean) {
  const { code, status } = error;
  const reason = reasonOf(error);
  // Something before the service can refuse a large body, in a form of its own.
  if (code === 'internal' && status === 413) return 'safe.why.file_too_large';
  if (code === 'internal' || (write && status >= 500 && code !== 'space_not_made')) {
    return write ? 'safe.why.notKnown' : 'safe.why.noAnswer';
  }
  return [`safe.why.${code}.${reason}`, `safe.why.${code}`, `errors.${code}`].find(known);
}

export interface WhyProps {
  error: ApiError | undefined;
  /** It was a change that was refused. */
  write?: boolean;
  onRetry?: () => void;
}

/** A refusal in words that are true for it, its code, and a way to ask again where that can help. */
export function Why({ error, write = false, onRetry }: WhyProps) {
  const { t, i18n } = useTranslation();
  const wait = useWait(error);
  if (!error) return null;
  const known = (key: string) =>
    typeof i18n.t(key, { returnObjects: true }) === 'string' && i18n.exists(key);
  const key = keyOf(error, write, known);
  const limited = error.code === 'rate_limited';
  const rest = limited && ` ${wait ? t('signin.wait', { count: wait }) : t('signin.waitOver')}`;
  const words = key && `${t(key)}${rest || ''}`;
  // A fault of the service has a number to ask about; a refusal that the person can mend has not.
  if (!words || error.status >= 500) {
    return (
      <ErrorState
        error={{ code: error.code, requestId: error.requestId, message: words ?? error.message }}
        {...(onRetry && { onRetry })}
        labels={{
          title: t('errors.title'),
          code: t('errors.codeLabel'),
          requestId: t('errors.requestId'),
          copy: t('errors.copy'),
          copied: t('errors.copied'),
          copyFailed: t('errors.copyFailed'),
          retry: t('common.retry'),
        }}
      />
    );
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <p role="alert" className="text-danger">
        {words}
      </p>
      {onRetry && <Button onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
}
