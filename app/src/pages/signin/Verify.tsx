import { Button, Field, Input } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import { ApiError } from '../../api/client';
import { useBrandName } from '../../shell/Brand';
import { useMemory, type Memory } from './memory';
import {
  Aside,
  Failed,
  formClass,
  Go,
  Loading,
  Done,
  Page,
  Refusal,
  useCountdown,
  useSend,
} from './shared';
import { isId, pageOf, post, readTransaction, Refused, type Transaction } from './transaction';
import { EXPIRED, load, useTransaction } from './useTransaction';

export function Verify() {
  const { secrets } = useMemory();
  // Kept for this visit: the token leaves the memory once it is answered.
  const [token] = useState(() => (secrets.path === '/verify' ? secrets.token : undefined));
  return token ? <Confirm token={token} /> : <Waiting />;
}

function Waiting() {
  const { t } = useTranslation();
  const name = useBrandName();
  const { body, failure, step, retry } = useTransaction();
  // As it was typed, known here or not. After a reload it is gone.
  const { address } = useMemory();
  const title = t('page.verify');
  if (failure) return <Failed title={title} failure={failure} onRetry={retry} />;
  if (!body) return <Loading />;
  return (
    <Page title={title} lead={t('common.accountAt', { name })}>
      <div className="wrap-anywhere">
        <p>{t('verify.sent')}</p>
        {address && <bdi className="font-semibold">{address}</bdi>}
      </div>
      <SendAgain transaction={body.transaction} step={step} />
    </Page>
  );
}

const PAUSE_MS = 60_000;

/** A new mail, 60 seconds after the arrival and after each use. */
function SendAgain({
  transaction,
  step,
}: {
  transaction: string;
  step: ReturnType<typeof useTransaction>['step'];
}) {
  const { t } = useTranslation();
  const { busy, refusal, waiting, send } = useSend();
  const [until, setUntil] = useState(() => Date.now() + PAUSE_MS);
  const [uses, setUses] = useState(0);
  const said = useRef<HTMLParagraphElement>(null);
  const pause = useCountdown(until);
  // The button is off again after a use, so the focus goes to what was said.
  useEffect(() => said.current?.focus(), [uses]);

  const again = () => {
    if (pause) return;
    setUses(0);
    void send(async () => {
      // By hand until api/heimdall.yaml has the route.
      const body: { transaction: string } = { transaction };
      try {
        await step(() => post('/register/resend', body));
        setUses(uses + 1);
      } finally {
        setUntil(Date.now() + PAUSE_MS);
      }
    });
  };

  return (
    <>
      <Refusal error={refusal} />
      {uses > 0 && (
        <p ref={said} tabIndex={-1} role="status" className="outline-none">
          {t('verify.sentAgain')}
        </p>
      )}
      <Button loading={busy} disabled={pause > 0 || waiting} onClick={again}>
        {pause > 0 && !waiting ? t('verify.againIn', { seconds: pause }) : t('verify.again')}
      </Button>
    </>
  );
}

/** The one use of a token: with its transaction, when that is one of this browser. */
async function confirm(memory: Memory, token: string, txn: string | undefined, password?: string) {
  let transaction = txn;
  if (transaction) {
    try {
      // Looked at first: nothing is sent for a transaction that is not of the OpenID Connect flow.
      await load(memory, transaction);
    } catch (error) {
      // The server says "expired" on another device, where the address can still be confirmed.
      if (!(error instanceof ApiError) || error.code !== 'transaction_expired') throw error;
      if (error instanceof Refused) throw error;
      transaction = undefined;
    }
  }
  const answer = await post('/register/verify', {
    token,
    ...(password ? { password } : {}),
    ...(transaction ? { transaction } : {}),
  });
  if (!transaction || answer === undefined) return undefined;
  const body = readTransaction(answer, transaction);
  memory.bodies.set(transaction, body);
  return body;
}

function Confirm({ token }: { token: string }) {
  const { t } = useTranslation();
  const lead = t('common.accountAt', { name: useBrandName() });
  const memory = useMemory();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const raw = search.get('txn');
  const txn = isId(raw) ? raw : undefined;
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState<ApiError>();
  const [attempt, setAttempt] = useState(0);
  // Asked for when nothing else shows that this is the person the link is about.
  const [password, setPassword] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  // Only a press sends the token: a mail scanner that runs scripts opens the page too. After one
  // press the answer is awaited, also by a page that is shown again.
  const [asked, setAsked] = useState(() => memory.verifying !== undefined);

  useEffect(() => {
    if (!asked) return;
    const work = (memory.verifying ??= confirm(memory, token, txn, password));
    let here = true;
    work.then(
      (body) => {
        memory.secrets.token = undefined;
        if (!here) return;
        if (isTransaction(body)) void navigate(pageOf(body), { replace: true });
        else setDone(true);
      },
      (error: unknown) => {
        if (!here) return;
        const problem = error instanceof ApiError ? error : new ApiError(0, 'internal', '');
        if (problem.code === 'transaction_expired') void navigate(EXPIRED, { replace: true });
        else setFailure(problem);
      },
    );
    return () => {
      here = false;
    };
  }, [memory, token, txn, navigate, attempt, asked, password]);

  const title = t('verify.title');
  if (failure) {
    const again = () => {
      memory.verifying = undefined;
      setFailure(undefined);
      setAttempt(attempt + 1);
    };
    // Nothing was changed, and the link stays good.
    const unproven =
      failure.code === 'password_required' ||
      (password !== undefined && ['invalid_credentials', 'rate_limited'].includes(failure.code));
    if (unproven) {
      const prove = (event: { preventDefault: () => void }) => {
        event.preventDefault();
        const value = input.current?.value;
        if (!value) return;
        setPassword(value);
        again();
      };
      return (
        <Page key="password" title={title} lead={lead}>
          {failure.code !== 'password_required' && <Refusal error={failure} />}
          <p>{t('verify.passwordNeeded')}</p>
          <form noValidate className={formClass} onSubmit={prove}>
            <Field label={t('verify.password')}>
              <Input ref={input} type="password" autoComplete="current-password" />
            </Field>
            <Button type="submit" variant="primary">
              {t('verify.confirm')}
            </Button>
          </form>
          <p className="text-small text-text-muted">{t('verify.noPassword')}</p>
          <Aside to="/forgot">{t('page.forgot')}</Aside>
        </Page>
      );
    }
    // A used or old token cannot be tried again.
    if (failure.code !== 'invalid_grant' && failure.code !== 'email_taken') {
      return <Failed title={title} failure={failure} onRetry={again} />;
    }
    return (
      <Page key="refused" title={title} lead={lead}>
        <Refusal error={failure} />
        <Home />
      </Page>
    );
  }
  if (!asked) {
    return (
      <Page key="ask" title={title} lead={lead}>
        <p>{t('verify.notYou')}</p>
        <Button variant="primary" onClick={() => setAsked(true)}>
          {t('verify.confirm')}
        </Button>
      </Page>
    );
  }
  if (!done) return <Loading />;
  return (
    <Page title={t('verify.confirmed')} lead={lead}>
      <Done>{t(txn ? 'verify.firstWindow' : 'verify.goOn')}</Done>
      {txn ? <Go to="/">{t('verify.signInHere')}</Go> : <Home />}
    </Page>
  );
}

const isTransaction = (value: unknown): value is Transaction =>
  typeof value === 'object' && value !== null && 'transaction' in value;

function Home() {
  const { t } = useTranslation();
  return (
    <Go main to="/">
      {t('common.signIn')}
    </Go>
  );
}
