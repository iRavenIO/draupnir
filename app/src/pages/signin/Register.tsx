import { Button, Checkbox, Field, Input, Link, Switch } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import { ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import { useBrandName } from '../../shell/Brand';
import { useSession } from '../../shell/session';
import { OwnWords } from '../../shell/SignInShell';
import { keepInvite, useMemory } from './memory';
import {
  Aside,
  Failed,
  formClass,
  Go,
  Loading,
  Page,
  Refusal,
  Stated,
  Told,
  submit,
  useFocusFirstError,
  useSend,
} from './shared';
import { post } from './transaction';
import { useTransaction } from './useTransaction';

interface Errors {
  email?: string;
  name?: string;
  password?: string;
  terms?: string;
}

export function Register() {
  const { secrets } = useMemory();
  const [search] = useSearchParams();
  // The link of an invitation has no transaction: one has to be begun first.
  const [alone] = useState(() =>
    !search.get('txn') && secrets.path === '/register' ? secrets.invite : undefined,
  );
  return alone ? <Invitation token={alone} /> : <Registration />;
}

function Invitation({ token }: { token: string }) {
  const { t } = useTranslation();
  const { auth, state } = useSession();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!keepInvite(token)) return void navigate('/', { replace: true });
    // The sign-in page is asked for even when this browser is signed in: a registration needs a
    // transaction that has no user yet.
    void auth.signIn('/', { login: true });
  }, [auth, token, navigate, attempt]);
  if (state.status === 'loading' && state.error) {
    return (
      <Page title={t('page.error')}>
        <Stated alert words={t('common.signInFailed')}>
          {t('errors.nothingChanged')}
        </Stated>
        <Button variant="primary" onClick={() => setAttempt(attempt + 1)}>
          {t('errors.startAgain')}
        </Button>
      </Page>
    );
  }
  return <Loading />;
}

function Registration() {
  const { t, i18n } = useTranslation();
  const { boot } = useSession();
  const memory = useMemory();
  const { invitation } = memory;
  const brand = useBrandName();
  const lead = t('common.accountAt', { name: brand });
  const [search] = useSearchParams();
  const { body, failure, step, retry } = useTransaction();
  const { busy, refusal, waiting, send } = useSend();
  const [errors, setErrors] = useState<Errors>({});
  const [show, setShow] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const email = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const form = useFocusFirstError(errors);
  const title = t('page.register');
  if (failure) return <Failed title={title} failure={failure} onRetry={retry} />;
  if (!body) return <Loading />;

  const invite = invitation?.txn === body.transaction ? invitation.token : undefined;
  const invited = invite ? (search.get('email') ?? '') : '';
  const terms = boot.portal.termsUrl;
  const back = `/signin?txn=${body.transaction}`;
  if (body.registration === 'closed') {
    return (
      <Page title={t('register.closedTitle')} lead={lead}>
        <Told>{t('register.closedText')}</Told>
        <Go main to={back}>
          {t('common.backToSignIn')}
        </Go>
      </Page>
    );
  }

  /** The server's one rule of a password is its length, and its refusal says it. */
  const refused = (error: unknown): boolean => {
    if (!(error instanceof ApiError) || error.code !== 'invalid_request') return false;
    const details = isRecord(error.details) ? error.details : {};
    const { field, min, max } = details;
    if (field === 'password') {
      const known = typeof min === 'number' && typeof max === 'number';
      setErrors({
        password: known ? t('password.length', { min, max }) : t('password.wrongLength'),
      });
    } else if (field === 'email') setErrors({ email: t('register.wrongEmail') });
    else return false;
    return true;
  };

  const register = () => {
    const address = email.current?.value.trim() ?? '';
    const displayName = name.current?.value.trim() ?? '';
    const secret = password.current?.value ?? '';
    const required = t('signin.required');
    const missing: Errors = {
      ...(address ? {} : { email: required }),
      ...(displayName ? {} : { name: required }),
      ...(secret ? {} : { password: required }),
      ...(terms && !accepted ? { terms: t('register.mustAccept') } : {}),
    };
    setErrors(missing);
    memory.address = address;
    if (Object.keys(missing).length) return;
    void send(async () => {
      try {
        await step(() =>
          post('/register', {
            transaction: body.transaction,
            email: address,
            password: secret,
            display_name: displayName,
            locale: i18n.language,
            ...(invite ? { invite } : {}),
          }),
        );
      } catch (error) {
        if (!refused(error)) throw error;
      } finally {
        if (password.current) password.current.value = '';
      }
    });
  };

  return (
    <Page title={title} lead={invite ? t('register.invited', { name: brand }) : lead}>
      <OwnWords />
      <Refusal error={refusal} kept />
      <form ref={form} noValidate className={formClass} onSubmit={submit(register)}>
        <Field label={t('signin.email')} error={errors.email}>
          <Input
            ref={email}
            type="email"
            autoComplete="username"
            defaultValue={invited || memory.address}
            readOnly={Boolean(invited)}
            className={invited ? 'border-transparent! bg-well!' : undefined}
          />
        </Field>
        <Field label={t('register.name')} error={errors.name}>
          <Input ref={name} autoComplete="name" />
        </Field>
        <Field label={t('signin.password')} error={errors.password}>
          <Input ref={password} type={show ? 'text' : 'password'} autoComplete="new-password" />
        </Field>
        <Switch label={t('password.show')} checked={show} onCheckedChange={setShow} />
        {terms && (
          // The rows are as high as a finger needs, 12 over and under the words: with these the words are 24
          // from their neighbours, and the refusal 4 from what it is about.
          <div className={`-mt-3 ${errors.terms ? 'mb-3' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <Checkbox
                label={t('register.accept')}
                checked={accepted}
                onCheckedChange={(value) => setAccepted(value === true)}
                aria-invalid={errors.terms ? true : undefined}
                aria-describedby={errors.terms ? 'terms-error' : undefined}
              />
              <Link href={terms} target="_blank" rel="noreferrer">
                {t('register.readTerms')}
              </Link>
            </div>
            {errors.terms && (
              <p
                id="terms-error"
                role="alert"
                data-refused
                className="-mt-2 text-small text-danger"
              >
                {errors.terms}
              </p>
            )}
          </div>
        )}
        <Button type="submit" variant="primary" loading={busy} disabled={waiting}>
          {t('register.submit')}
        </Button>
      </form>
      <Aside to={back}>{t('common.backToSignIn')}</Aside>
    </Page>
  );
}
