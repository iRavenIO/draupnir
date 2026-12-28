// What the pages of signing in share: the heading and the focus, the words of a refusal, the wait
// after too many attempts, and a form that is sent once at a time.
import { Button, buttonClass, IconButton, Link } from '@iraven/odin-ui';
import { Check, CircleAlert, CircleCheck, Copy, Info, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as To } from 'react-router';

import { ApiError } from '../../api/client';
import { headClass, Title } from '../../shell/SignInCard';
import { useMemory } from './memory';

const DEFAULT_WAIT = 60;

/**
 * A page with its heading and one line under it. The first page of a visit puts the cursor in its first
 * field; a later one, reached without a load, puts it on the heading so that the change is heard. A
 * question that follows another one of the same page (`asks`) puts it in its field.
 */
export function Page({
  title,
  lead,
  asks = false,
  children,
}: {
  title: string;
  lead?: ReactNode;
  asks?: boolean;
  children?: ReactNode;
}) {
  const memory = useMemory();
  const box = useRef<HTMLDivElement>(null);
  const first = useRef<boolean>(undefined);
  useEffect(() => {
    first.current ??= !memory.shown;
    memory.shown = true;
    const field = box.current?.querySelector('input:not([readonly])');
    const target = (first.current || asks) && field ? field : box.current?.querySelector('h1');
    if (target instanceof HTMLElement) target.focus();
  }, [memory, asks]);
  return (
    <div ref={box} className="flex min-w-0 flex-col gap-5">
      <div className={headClass}>
        <Title>{title}</Title>
        {lead && <div className="text-text-muted">{lead}</div>}
      </div>
      {children}
    </div>
  );
}

export function Loading() {
  const { t } = useTranslation();
  // The shape of a question: its title, a field and the button. No heading: it comes with the page, so
  // that the focus and a reader meet it once.
  return (
    <div role="status" className="flex animate-wait flex-col gap-3">
      <span className="sr-only">{t('common.loading')}</span>
      <span aria-hidden className="h-5 w-3/5 rounded-badge bg-border" />
      <span aria-hidden className="mt-3 h-control rounded-row bg-border" />
      <span aria-hidden className="h-control rounded-full bg-border" />
    </div>
  );
}

/** A code: digits of equal width, a little apart. */
export const digits = 'tabular-nums [letter-spacing:var(--space-half)]';

/** What belongs together on a page: the fields and their button, or the other ways. */
export const formClass = 'flex min-w-0 flex-col gap-3';

/** A way to go on that is an address: over the whole width, as the buttons are. */
export function Go({ to, main, children }: { to: string; main?: boolean; children: ReactNode }) {
  return (
    <To to={to} className={buttonClass(main ? 'primary' : 'secondary')}>
      {children}
    </To>
  );
}

/**
 * A way back or aside: a link in a line of its own, as high as a finger needs. The height reaches into
 * the space around the line, so that the line stands as far from its neighbours as any other.
 */
export function Aside({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link asChild className="-my-3 inline-flex min-h-control items-center self-start">
      <To to={to}>{children}</To>
    </Link>
  );
}

/** A transaction that could not be loaded or finished. */
export function Failed({
  title,
  failure,
  onRetry,
}: {
  title: string;
  failure: ApiError;
  onRetry: () => void;
}) {
  return (
    <Page title={title}>
      <Refusal error={failure} />
      <Retry onRetry={onRetry} />
    </Page>
  );
}

function Retry({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="primary" onClick={onRetry}>
      {t('common.retry')}
    </Button>
  );
}

// The codes a page says in its own words; the server's sentence is not shown for them.
const OWN = [
  'invalid_credentials',
  'invalid_grant',
  'invalid_request',
  'domain_not_allowed',
  'provider_unavailable',
  'email_not_verified',
  'registration_closed',
  'email_taken',
  'unknown_state',
];

/** The one shape of a notice: it fills the width that it stands in. */
export const band = 'flex w-full min-w-0 flex-col items-start rounded-row p-3 wrap-anywhere';
const refused = `${band} bg-danger-subtle outline-none`;

/** The sentence of a refusal, with its icon: the state is never told by the colour alone. */
function Sign({ children }: { children: string }) {
  // The first sentence is the refusal; what follows it is read as any other text.
  const [, first = children, rest] = /^(.+?[.!?]) (.+)$/.exec(children) ?? [];
  return (
    <p className="flex items-start gap-2 font-semibold">
      <CircleAlert aria-hidden className="mt-(--space-half) size-4 shrink-0 text-danger" />
      <span>
        {first}
        {rest && <span className="font-regular"> {rest}</span>}
      </span>
    </p>
  );
}

/** How things are here: nothing failed. */
export function Told({ children }: { children: ReactNode }) {
  return (
    <div className={`${band} bg-info-subtle`}>
      <p className="flex items-start gap-2">
        <Info aria-hidden className="mt-(--space-half) size-4 shrink-0 text-info" />
        {children}
      </p>
    </div>
  );
}

/** The first sentence after something went well. */
export function Done({ children }: { children: ReactNode }) {
  return (
    <div role="status" className={`${band} bg-success-subtle`}>
      <p className="flex items-start gap-2">
        <CircleCheck aria-hidden className="mt-(--space-half) size-4 shrink-0 text-success" />
        {children}
      </p>
    </div>
  );
}

/** What has to be known before going on. */
export function Warned({ children }: { children: ReactNode }) {
  return (
    <div className={`${band} bg-warning-subtle text-body`}>
      <p className="flex items-start gap-2">
        <TriangleAlert aria-hidden className="mt-(--space-half) size-4 shrink-0 text-warning" />
        {children}
      </p>
    </div>
  );
}

/** The code of a failure and the id of its request, for whoever is asked for help. */
export function Codes({ code, requestId }: { code: string; requestId?: string | undefined }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<boolean>();
  const copy = async (text: string) => {
    try {
      // Without TLS there is no clipboard at all: this throws too.
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const Icon = copied ? Check : Copy;
  return (
    <div className="flex min-w-0 flex-col text-small text-text-muted">
      <p className="wrap-anywhere">
        {t('errors.codeLabel')} <code className="select-all">{code}</code>
      </p>
      {requestId && (
        <div className="flex min-w-0 items-center gap-1 md:[--control-height:var(--space-6)]">
          <p className="min-w-0 wrap-anywhere">
            {t('errors.requestId')} <code className="select-all">{requestId}</code>
          </p>
          <IconButton
            label={t('errors.copy')}
            icon={<Icon aria-hidden className="size-4" />}
            onClick={() => void copy(requestId)}
          />
        </div>
      )}
      <p role="status">
        {copied !== undefined && t(copied ? 'errors.copied' : 'errors.copyFailed')}
      </p>
    </div>
  );
}

/** A refusal that the page is about from the start: the same look, and the focus stays on the heading. */
export function Stated({
  words,
  alert,
  children,
}: {
  words: string;
  alert?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={refused}>
      <div role={alert ? 'alert' : undefined}>
        <Sign>{words}</Sign>
      </div>
      {children && <p className="ps-5">{children}</p>}
    </div>
  );
}

/**
 * What was refused, in one sentence. It takes the focus when it is new. `kept` is for a form with more
 * in it than a password or a code: it says what was not lost.
 */
export function Refusal({
  error,
  id,
  kept = false,
}: {
  error: ApiError | undefined;
  id?: string;
  kept?: boolean;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const wait = useWait(error);
  useEffect(() => box.current?.focus(), [error]);
  if (!error) return null;
  const limited = error.code === 'rate_limited';
  // Nothing came back: the network is away, or the server is.
  const silent = error.status === 0 && error.message !== '';
  if (!limited && !silent && !OWN.includes(error.code)) {
    return (
      <div ref={box} id={id} tabIndex={-1} className={`${formClass} w-full outline-none`}>
        <div role="alert" className={refused}>
          <Sign>{t('errors.title')}</Sign>
          <p className="ps-5">{error.message}</p>
        </div>
        <Codes code={error.code} requestId={error.requestId} />
      </div>
    );
  }
  return (
    <div ref={box} id={id} tabIndex={-1} className={refused}>
      <div role="alert">
        <Sign>{t(silent ? 'errors.noAnswer' : `errors.${error.code}`)}</Sign>
      </div>
      {limited && (
        <p className="ps-5">{wait ? t('signin.wait', { count: wait }) : t('signin.waitOver')}</p>
      )}
      {kept && (limited || silent) && <p className="ps-5">{t('errors.kept')}</p>}
    </div>
  );
}

/** Seconds until a moment, by the clock of the machine; 0 when it has passed. */
export function useCountdown(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  const [seen, setSeen] = useState(until);
  if (seen !== until) {
    setSeen(until);
    setNow(Date.now());
  }
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** Seconds left of a rate_limited; 0 when there is nothing to wait. */
export function useWait(error: ApiError | undefined): number {
  const [until, setUntil] = useState<{ error: ApiError; at: number }>();
  if (error?.code === 'rate_limited' && until?.error !== error) {
    setUntil({ error, at: Date.now() + (error.retryAfter || DEFAULT_WAIT) * 1000 });
  }
  return useCountdown(error && until?.error === error ? until.at : 0);
}

/** A form's sending: one at a time, and what the server refused. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<ApiError>();
  const running = useRef(false);
  const wait = useWait(refusal);
  const send = async (work: () => Promise<unknown>) => {
    if (running.current || wait) return;
    running.current = true;
    setBusy(true);
    setRefusal(undefined);
    try {
      await work();
    } catch (error) {
      setRefusal(error instanceof ApiError ? error : new ApiError(0, 'internal', ''));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  // On another question the refusal of the last one is no longer true; the wait still is.
  const forget = useCallback(
    () => setRefusal((one) => (one?.code === 'rate_limited' ? one : undefined)),
    [],
  );
  return { busy, refusal, waiting: wait > 0, send, forget };
}

export const submit = (work: () => void) => (event: FormEvent) => {
  event.preventDefault();
  work();
};

/** Moves the focus to the first field that has an error, each time the errors are new. */
export function useFocusFirstError(errors: object) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const field = form.current?.querySelector('[aria-invalid="true"]');
    if (field instanceof HTMLElement) field.focus();
  }, [errors]);
  return form;
}
