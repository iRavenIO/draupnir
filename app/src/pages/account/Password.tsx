import { Button, Field, Input, Switch } from '@iraven/odin-ui';
import { Lock } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api, ApiError } from '../../api/client';
import { isRecord } from '../../api/read';
import { Done, submit, useSend } from '../signin/shared';
import { useCancel } from '../../shell/leave';
import { ME, Refused } from './common';
import type { Me } from './common';
import { formClass, Line } from './Line';

export function Password({
  me,
  main,
  onOpen,
}: {
  me: Me;
  /** Its button is the main one of the page: no other form with one is open. */
  main: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { busy, refusal, waiting, send } = useSend();
  const current = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  const [wrong, setWrong] = useState<string>();
  const [done, setDone] = useState(false);
  const [open, keepOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const cancel = useCancel(dirty ? t('safe.section.leave') : undefined);
  const setOpen = (next: boolean) => {
    keepOpen(next);
    onOpen(next);
  };

  const change = () => {
    const before = current.current?.value ?? '';
    const secret = next.current?.value ?? '';
    setDone(false);
    setWrong(secret && (!me.hasPassword || before) ? undefined : t('signin.required'));
    if (!secret || (me.hasPassword && !before)) return;
    void send(async () => {
      try {
        await api('POST', `${ME}/password`, {
          body: { ...(before ? { current: before } : {}), new: secret },
        });
        setDone(true);
      } catch (error) {
        const field =
          error instanceof ApiError && isRecord(error.details) ? error.details : undefined;
        const { min, max } = field ?? {};
        if (typeof min !== 'number' || typeof max !== 'number') throw error;
        setWrong(t('password.length', { min, max }));
      } finally {
        if (current.current) current.current.value = '';
        if (next.current) next.current.value = '';
        setDirty(false);
      }
    });
  };

  const opener = me.hasPassword ? 'change' : 'set';
  const form = (
    <form
      noValidate
      className={formClass}
      onSubmit={submit(change)}
      onInput={() => setDirty(Boolean(current.current?.value || next.current?.value))}
    >
      {me.hasPassword && (
        <Field label={t('account.password.current')}>
          <Input ref={current} type={show ? 'text' : 'password'} autoComplete="current-password" />
        </Field>
      )}
      <Field label={t('reset.password')} error={wrong}>
        <Input ref={next} type={show ? 'text' : 'password'} autoComplete="new-password" />
      </Field>
      <Switch label={t('password.show')} checked={show} onCheckedChange={setShow} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant={main ? 'primary' : 'secondary'}
          loading={busy}
          disabled={waiting}
        >
          {t('reset.submit')}
        </Button>
        <Button
          onClick={() =>
            cancel(() => {
              setDirty(false);
              setOpen(false);
            })
          }
        >
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
  return (
    <Line
      icon={<Lock />}
      title={t('signin.password')}
      detail={t(me.hasPassword ? 'account.password.about' : 'account.password.none')}
      below={
        open && (
          <>
            {form}
            {done && <Done>{t('account.password.done')}</Done>}
            <Refused error={refusal} />
          </>
        )
      }
    >
      {!open && (
        <Button aria-label={t(`account.password.${opener}`)} onClick={() => setOpen(true)}>
          {t(`account.short.${opener}`)}
        </Button>
      )}
    </Line>
  );
}
