// Signing in, one question on a page: the address first, then the password or the code from the mail.
// The passkey and the outside providers stand under the first question, in a fixed order.
// No question sends the address by itself, so nobody learns from the pages,
// or from their time, whether it is known here.
import { Button, buttonClass, Field, Input, Link } from '@iraven/odin-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as To, useLocation, useNavigate } from 'react-router';

import { ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import { useBrandName } from '../../shell/Brand';
import { OwnWords } from '../../shell/SignInShell';
import { Where } from './Client';
import { useMemory } from './memory';
import {
  Aside,
  digits,
  Failed,
  formClass,
  Loading,
  Page,
  Refusal,
  submit,
  useFocusFirstError,
  useSend,
} from './shared';
import { BASE, post, type Transaction } from './transaction';
import { useTransaction } from './useTransaction';
import { credentialJSON, passkeys, requestOptions } from './webauthn';

export function SignIn() {
  const { t } = useTranslation();
  const name = useBrandName();
  const { body, failure, step, retry } = useTransaction();
  const title = t('page.signin', { name });
  if (failure) return <Failed title={title} failure={failure} onRetry={retry} />;
  if (!body) return <Loading />;
  return <Ways body={body} step={step} title={title} />;
}

type Step = ReturnType<typeof useTransaction>['step'];
type Question = 'address' | 'password' | 'code';

/** Which question is asked: an entry of the browser's history, so that its "back" works too. */
function useQuestion(ways: Transaction['ways']) {
  const memory = useMemory();
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const wanted: unknown = isRecord(state) ? state['ask'] : undefined;
  // After a reload the address is gone, and it is asked for again.
  const known = memory.address !== '';
  const question: Question =
    known && wanted === 'password' && ways.password
      ? 'password'
      : known && wanted === 'code' && ways.email_code
        ? 'code'
        : 'address';
  const ask = (next: Question, back = false) => {
    if (next !== question) {
      void navigate({ pathname, search }, { state: { ask: next }, replace: back });
    }
  };
  return { question, ask };
}

function Ways({ body, step, title }: { body: Transaction; step: Step; title: string }) {
  const { t, i18n } = useTranslation();
  const memory = useMemory();
  const { ways, client, transaction, registration } = body;
  const { busy, refusal, waiting, send, forget } = useSend();
  const { question, ask } = useQuestion(ways);
  const [errors, setErrors] = useState<{ email?: string; password?: string; code?: string }>({});
  // The button that waits, and how often a code was mailed.
  const [pressed, setPressed] = useState<'main' | 'passkey' | 'mail'>('main');
  const [mails, setMails] = useState(0);
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const code = useRef<HTMLInputElement>(null);
  const form = useFocusFirstError(errors);
  const conditional = useRef<AbortController>(undefined);
  const passkey = ways.passkey && passkeys();
  const [autofill, setAutofill] = useState(false);

  useEffect(() => {
    setErrors({});
    forget();
  }, [question, forget]);

  const askPasskey = async (mediation: CredentialMediationRequirement, signal?: AbortSignal) => {
    const options = requestOptions(await post('/signin/passkey/options', { transaction }));
    const credential = await navigator.credentials.get({
      publicKey: options,
      mediation,
      ...(signal ? { signal } : {}),
    });
    const answer = credentialJSON(credential);
    await step(() => post('/signin/passkey/verify', { transaction, credential: answer }));
  };

  // Offered in the browser's autofill of the address field, where the browser can.
  useEffect(() => {
    if (!passkey) return;
    const stop = new AbortController();
    conditional.current = stop;
    void (async () => {
      const can = await window.PublicKeyCredential.isConditionalMediationAvailable?.();
      if (!can || stop.signal.aborted) return;
      setAutofill(true);
      // Nobody asked for it, so nothing is said when it does not happen.
      await askPasskey('conditional', stop.signal).catch(() => {});
    })();
    return () => stop.abort();
    // Once for a transaction.
  }, [passkey, transaction]);

  const pressPasskey = () => {
    conditional.current?.abort();
    setPressed('passkey');
    void send(async () => {
      try {
        await askPasskey('optional');
      } catch (error) {
        // The user closed the browser's window: nothing to say.
        if (error instanceof ApiError) throw error;
      }
    });
  };

  const required = t('signin.required');

  const mail = (by: 'main' | 'mail') => {
    setPressed(by);
    void send(async () => {
      await post('/signin/email-code/send', {
        transaction,
        email: memory.address,
        locale: i18n.language,
      });
      setMails((one) => one + 1);
      ask('code');
    });
  };

  const goOn = () => {
    const typed = email.current?.value.trim() ?? '';
    setErrors(typed ? {} : { email: required });
    if (!typed) return;
    memory.address = typed;
    if (ways.password) ask('password');
    else mail('main');
  };

  const signIn = () => {
    const secret = password.current?.value ?? '';
    setErrors(secret ? {} : { password: required });
    if (!secret) return;
    setPressed('main');
    void send(async () => {
      try {
        await step(() =>
          post('/signin/password', { transaction, email: memory.address, password: secret }),
        );
      } finally {
        if (password.current) password.current.value = '';
      }
    });
  };

  const sendCode = () => {
    // As the mail writes it or as it is pasted: spaces do not count.
    const value = code.current?.value.replace(/\s/g, '') ?? '';
    const wrong = !value ? required : /^\d{8}$/.test(value) ? undefined : t('signin.codeWrong');
    setErrors(wrong ? { code: wrong } : {});
    if (wrong) return;
    setPressed('main');
    void send(() => step(() => post('/signin/email-code/verify', { transaction, code: value })));
  };

  const described = refusal ? { 'aria-describedby': 'refusal' } : {};
  const query = `?txn=${transaction}`;
  const lead = <Where client={client} />;
  const refused = <Refusal id="refusal" error={refusal} kept />;
  const main = (words: string) => (
    <Button
      type="submit"
      variant="primary"
      loading={busy && pressed === 'main'}
      disabled={waiting || (busy && pressed !== 'main')}
    >
      {words}
    </Button>
  );
  const mailMe = (words: string) => (
    <Button
      disabled={waiting || (busy && pressed !== 'mail')}
      loading={busy && pressed === 'mail'}
      onClick={() => mail('mail')}
    >
      {words}
    </Button>
  );

  if (question === 'password') {
    return (
      <Page key="password" asks title={title} lead={lead}>
        {refused}
        <div className={formClass}>
          <Typed address={memory.address} onOther={() => ask('address', true)} />
          <form ref={form} noValidate className={formClass} onSubmit={submit(signIn)}>
            {/* For the password manager: the address that the password belongs to. */}
            <input
              type="email"
              name="email"
              autoComplete="username"
              value={memory.address}
              readOnly
              hidden
            />
            <Field label={t('signin.password')} error={errors.password}>
              <Input
                ref={password}
                type="password"
                name="password"
                autoComplete="current-password"
                {...described}
              />
            </Field>
            {main(t(busy && pressed === 'main' ? 'signin.signingIn' : 'signin.submit'))}
          </form>
        </div>
        {ways.email_code && (
          <>
            <Or />
            {mailMe(t('signin.mailCode'))}
          </>
        )}
        <Aside to={`/forgot${query}`}>{t('page.forgot')}</Aside>
      </Page>
    );
  }

  if (question === 'code') {
    return (
      <Page key="code" asks title={title} lead={lead}>
        {refused}
        <div className={formClass}>
          <Typed address={memory.address} onOther={() => ask('address', true)} />
          <p key={mails} role="status">
            {t('signin.codeSent')}
          </p>
          <form ref={form} noValidate className={formClass} onSubmit={submit(sendCode)}>
            <Field label={t('signin.code')} help={t('signin.codeDigits')} error={errors.code}>
              <Input
                ref={code}
                className={digits}
                inputMode="numeric"
                autoComplete="one-time-code"
                {...described}
              />
            </Field>
            {main(t('signin.codeSubmit'))}
          </form>
        </div>
        {mailMe(t('signin.mailAgain'))}
        {ways.password && (
          <Link asChild className="-my-3 min-h-control cursor-pointer self-start">
            <button type="button" onClick={() => ask('password', true)}>
              {t('signin.usePassword')}
            </button>
          </Link>
        )}
      </Page>
    );
  }

  const asksAddress = ways.password || ways.email_code;
  const others = passkey || ways.providers.length > 0;
  // Without a question the first way is the main one.
  const look = (at: number) => (asksAddress || at > 0 ? 'secondary' : 'primary');
  return (
    <Page key="address" asks={memory.address !== ''} title={title} lead={lead}>
      <OwnWords />
      {refused}
      {asksAddress && (
        <form ref={form} noValidate className={formClass} onSubmit={submit(goOn)}>
          <Field label={t('signin.email')} error={errors.email}>
            <Input
              ref={email}
              type="email"
              name="email"
              defaultValue={memory.address}
              autoComplete={autofill ? 'username webauthn' : 'username'}
              {...described}
            />
          </Field>
          {main(t('signin.codeSubmit'))}
        </form>
      )}
      {others && asksAddress && <Or />}
      {others && (
        <div className={formClass}>
          {passkey && (
            <Button
              variant={look(0)}
              disabled={waiting || (busy && pressed !== 'passkey')}
              loading={busy && pressed === 'passkey'}
              onClick={pressPasskey}
            >
              {t('signin.passkey')}
            </Button>
          )}
          {ways.providers.map((provider, at) => (
            <a
              key={provider.id}
              href={`${BASE}/signin/sso/${provider.id}${query}`}
              className={buttonClass(look(passkey ? at + 1 : at))}
            >
              <span className="min-w-0 wrap-anywhere">
                {t('signin.provider', { name: provider.name })}
              </span>
            </a>
          ))}
        </div>
      )}
      {!asksAddress && !others && <p>{t('signin.noWay')}</p>}
      {registration !== 'closed' && (
        <p className="text-small text-text-muted">
          {t('signin.newHere')}{' '}
          <Link asChild>
            <To to={`/register${query}`}>{t('signin.create')}</To>
          </Link>
          {t('signin.whenMade')}
        </p>
      )}
    </Page>
  );
}

function Or() {
  const { t } = useTranslation();
  const line = <span aria-hidden className="grow border-t border-border" />;
  return (
    <div className="flex items-center gap-3 text-text-3">
      {line}
      {t('signin.or')}
      {line}
    </div>
  );
}

/** Whose password or code is asked for, and the way back to that question. */
function Typed({ address, onOther }: { address: string; onOther: () => void }): ReactNode {
  const { t } = useTranslation();
  return (
    // A long address is cut at its end: beside the link on a wide window, over it on a phone.
    <div className="-my-1 flex min-w-0 flex-wrap items-center justify-between gap-x-3 md:flex-nowrap">
      <bdi title={address} className="max-w-full min-w-0 truncate font-semibold">
        {address}
      </bdi>
      <Link asChild className="-my-2 min-h-control shrink-0 cursor-pointer">
        <button type="button" onClick={onOther}>
          {t('signin.otherAddress')}
        </button>
      </Link>
    </div>
  );
}
