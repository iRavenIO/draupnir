import { Button, Field, Input, Switch } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import { useBrandName } from '../../shell/Brand';
import { useMemory } from './memory';
import { Done, formClass, Go, Page, Refusal, submit, useFocusFirstError, useSend } from './shared';
import { post } from './transaction';

export function Reset() {
  const { t } = useTranslation();
  const lead = t('common.accountAt', { name: useBrandName() });
  const { secrets } = useMemory();
  const token = secrets.path === '/reset' ? secrets.token : undefined;
  const { busy, refusal, waiting, send } = useSend();
  const [errors, setErrors] = useState<{ password?: string }>({});
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const password = useRef<HTMLInputElement>(null);
  const form = useFocusFirstError(errors);
  const title = t('page.reset');

  if (done) {
    return (
      <Page key="done" title={t('reset.done')} lead={lead}>
        <Done>{t('reset.next')}</Done>
        <Go main to="/">
          {t('common.signIn')}
        </Go>
      </Page>
    );
  }
  if (!token) {
    return (
      <Page title={t('reset.noTokenTitle')} lead={lead}>
        <p>{t('reset.noToken')}</p>
        <Go main to="/forgot">
          {t('reset.newMail')}
        </Go>
      </Page>
    );
  }

  const save = () => {
    const secret = password.current?.value ?? '';
    setErrors(secret ? {} : { password: t('signin.required') });
    if (!secret) return;
    void send(async () => {
      try {
        await post('/password/reset', { token, password: secret });
        secrets.token = undefined;
        setDone(true);
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'invalid_request') throw error;
        const { min, max } = isRecord(error.details) ? error.details : {};
        const known = typeof min === 'number' && typeof max === 'number';
        setErrors({
          password: known ? t('password.length', { min, max }) : t('password.wrongLength'),
        });
      } finally {
        if (password.current) password.current.value = '';
      }
    });
  };

  return (
    <Page title={title} lead={lead}>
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
      {refusal?.code === 'invalid_grant' && <Go to="/forgot">{t('reset.newMail')}</Go>}
    </Page>
  );
}
