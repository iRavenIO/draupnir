// The step of a person whose password was set by somebody else: it is good for choosing another one.
import { Button, Field, Input, Switch } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import {
  Failed,
  formClass,
  Loading,
  Page,
  Refusal,
  submit,
  useFocusFirstError,
  useSend,
} from './shared';
import { post } from './transaction';
import { useTransaction } from './useTransaction';

/** The words for a refused password: by the reason that Heimdall names, else by what can be told here. */
function refusedAs(secret: string, reason: unknown, min: unknown, max: unknown): string {
  const known = typeof min === 'number' && typeof max === 'number';
  if (reason === 'same_password') return 'newPassword.another';
  if (reason === 'password_rules') return known ? 'password.length' : 'password.wrongLength';
  if (!known) return 'newPassword.refused';
  // Heimdall counts the characters of the NFC form. One that fits is the one that was given.
  const length = [...secret.normalize('NFC')].length;
  return length < min || length > max ? 'password.length' : 'newPassword.another';
}

export function NewPassword() {
  const { t } = useTranslation();
  const { body, failure, step, retry } = useTransaction();
  const { busy, refusal, waiting, send } = useSend();
  const [errors, setErrors] = useState<{ password?: string }>({});
  const [show, setShow] = useState(false);
  const password = useRef<HTMLInputElement>(null);
  const form = useFocusFirstError(errors);
  const title = t('page.newPassword');
  if (failure) return <Failed title={title} failure={failure} onRetry={retry} />;
  if (!body) return <Loading />;

  const save = () => {
    const secret = password.current?.value ?? '';
    setErrors(secret ? {} : { password: t('signin.required') });
    if (!secret) return;
    void send(async () => {
      try {
        await step(() =>
          post('/signin/new-password', { transaction: body.transaction, password: secret }),
        );
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'invalid_request') throw error;
        const { field, reason, min, max } = isRecord(error.details) ? error.details : {};
        if (field !== 'password') throw error;
        setErrors({ password: t(refusedAs(secret, reason, min, max), { min, max }) });
      } finally {
        if (password.current) password.current.value = '';
      }
    });
  };

  return (
    <Page title={title} lead={t('newPassword.why')}>
      <Refusal error={refusal} />
      <form ref={form} noValidate className={formClass} onSubmit={submit(save)}>
        <Field label={t('reset.password')} error={errors.password}>
          <Input ref={password} type={show ? 'text' : 'password'} autoComplete="new-password" />
        </Field>
        <Switch label={t('password.show')} checked={show} onCheckedChange={setShow} />
        <Button type="submit" variant="primary" loading={busy} disabled={waiting}>
          {t('reset.submit')}
        </Button>
      </form>
    </Page>
  );
}
