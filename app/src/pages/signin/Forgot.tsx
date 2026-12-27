import { Button, Field, Input } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useBrandName } from '../../shell/Brand';
import { useMemory } from './memory';
import { Aside, formClass, Go, Page, Refusal, submit, useFocusFirstError, useSend } from './shared';
import { isId, post } from './transaction';

export function Forgot() {
  const { t, i18n } = useTranslation();
  const memory = useMemory();
  const lead = t('common.accountAt', { name: useBrandName() });
  const [search] = useSearchParams();
  const txn = search.get('txn');
  const { busy, refusal, waiting, send } = useSend();
  const [errors, setErrors] = useState<{ email?: string }>({});
  const [sent, setSent] = useState(false);
  const email = useRef<HTMLInputElement>(null);
  const form = useFocusFirstError(errors);
  const title = t('page.forgot');
  const back = isId(txn) ? `/signin?txn=${txn}` : '/';

  const ask = () => {
    const address = email.current?.value.trim() ?? '';
    setErrors(address ? {} : { email: t('signin.required') });
    if (!address) return;
    memory.address = address;
    void send(async () => {
      await post('/password/forgot', {
        email: address,
        client_id: 'cli_draupnir',
        locale: i18n.language,
      });
      setSent(true);
    });
  };

  if (sent) {
    return (
      <Page key="sent" title={t('page.verify')} lead={lead}>
        <p role="status">{t('forgot.sent')}</p>
        <Go main to={back}>
          {t('common.backToSignIn')}
        </Go>
      </Page>
    );
  }
  return (
    <Page title={title} lead={lead}>
      <Refusal error={refusal} kept />
      <form ref={form} noValidate className={formClass} onSubmit={submit(ask)}>
        <Field label={t('signin.email')} error={errors.email}>
          <Input ref={email} type="email" autoComplete="username" defaultValue={memory.address} />
        </Field>
        <Button type="submit" variant="primary" loading={busy} disabled={waiting}>
          {t('forgot.submit')}
        </Button>
      </form>
      <Aside to={back}>{t('common.backToSignIn')}</Aside>
    </Page>
  );
}
