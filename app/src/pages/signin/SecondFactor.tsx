import { Button, Field, Input } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useBrandName } from '../../shell/Brand';
import { PORTAL, Said } from './Client';
import {
  Aside,
  Failed,
  formClass,
  Loading,
  Page,
  Refusal,
  submit,
  useFocusFirstError,
  useSend,
  digits,
} from './shared';
import { post } from './transaction';
import { useTransaction } from './useTransaction';

export function SecondFactor() {
  const { t } = useTranslation();
  const name = useBrandName();
  const { body, failure, step, retry } = useTransaction();
  const { busy, refusal, waiting, send } = useSend();
  const [error, setError] = useState<{ code?: string }>({});
  const [recovery, setRecovery] = useState(false);
  // Once the person has chosen between the two, the cursor goes to the field.
  const [chosen, setChosen] = useState(false);
  const code = useRef<HTMLInputElement>(null);
  const form = useFocusFirstError(error);
  const title = t('page.second');
  if (failure) return <Failed title={title} failure={failure} onRetry={retry} />;
  if (!body) return <Loading />;

  const check = () => {
    const value = code.current?.value.trim() ?? '';
    setError(value ? {} : { code: t('signin.required') });
    if (!value) return;
    void send(async () => {
      try {
        await step(() => post('/signin/totp', { transaction: body.transaction, code: value }));
      } finally {
        if (code.current) code.current.value = '';
      }
    });
  };

  // The other field is a new one: what is typed goes there.
  const other = () => {
    setError({});
    setRecovery(!recovery);
    setChosen(true);
  };

  return (
    <Page key={String(recovery)} asks={chosen} title={title} lead={t('common.toSignIn', { name })}>
      <Refusal id="refusal" error={refusal} />
      <form ref={form} noValidate className={formClass} onSubmit={submit(check)}>
        <Field label={t(recovery ? 'second.recovery' : 'second.code')} error={error.code}>
          <Input
            ref={code}
            className={digits}
            {...(recovery
              ? { autoComplete: 'off' }
              : { autoComplete: 'one-time-code', inputMode: 'numeric' as const })}
            {...(refusal ? { 'aria-describedby': 'refusal' } : {})}
          />
        </Field>
        <Button type="submit" variant="primary" loading={busy} disabled={waiting}>
          {t('signin.codeSubmit')}
        </Button>
      </form>
      <Button onClick={other}>{t(recovery ? 'second.useCode' : 'second.useRecovery')}</Button>
      {/* The first step cannot be asked again: another account begins anew, where this began. */}
      {body.client.id === PORTAL ? (
        <Aside to="/">{t('second.startAgain')}</Aside>
      ) : (
        <div className="text-small text-text-muted">
          <Said words="second.otherApp" value={body.client.name || name} plain />
        </div>
      )}
    </Page>
  );
}
