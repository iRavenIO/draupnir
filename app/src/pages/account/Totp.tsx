import { Button, CopyButton, Field, Input } from '@iraven/odin-ui';
import { Smartphone } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { submit, useSend } from '../signin/shared';
import { ME, Refused, Remove } from './common';
import type { Me } from './common';
import { fieldsClass, Line } from './Line';
import { Once } from './Once';
import { qr } from './qr';

const PATH = `${ME}/totp`;
const unreadable = () => new ApiError(200, 'internal', 'The answer could not be read.');

export function Totp({
  me,
  reload,
  onSetUp,
}: {
  me: Me;
  reload: () => Promise<void>;
  /** Told while the set-up is open: its own button is then the main one. */
  onSetUp: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const starting = useSend();
  const confirming = useSend();
  const removing = useSend();
  const code = useRef<HTMLInputElement>(null);
  // Both are secrets: they are here and in the page only while they are shown.
  const [setup, keepSetup] = useState<{ secret: string; uri: string }>();
  const [codes, setCodes] = useState<string[]>();
  const setSetup = (next: typeof setup) => {
    keepSetup(next);
    onSetUp(next !== undefined);
  };

  const start = () =>
    void starting.send(async () => {
      const made = await api<unknown>('POST', PATH, { body: {} });
      const secret = isRecord(made) ? textOf(made['secret']) : '';
      const uri = isRecord(made) ? textOf(made['uri']) : '';
      if (!secret || !uri.startsWith('otpauth://') || uri.length > 1000) throw unreadable();
      setSetup({ secret, uri });
    });
  const confirm = () => {
    const value = code.current?.value.trim() ?? '';
    if (!value) return;
    void confirming.send(async () => {
      try {
        const answer = await api<unknown>('POST', `${PATH}/confirm`, { body: { code: value } });
        const list = isRecord(answer) ? answer['recovery_codes'] : undefined;
        if (!Array.isArray(list)) throw unreadable();
        setCodes(list.filter((one): one is string => typeof one === 'string'));
        setSetup(undefined);
      } finally {
        if (code.current) code.current.value = '';
      }
    });
  };
  const remove = (proof?: string) =>
    void removing.send(async () => {
      await api('DELETE', PATH, proof ? { body: { code: proof } } : {});
      await reload();
    });

  return (
    <Line
      icon={<Smartphone />}
      title={t('account.totp.title')}
      detail={t(me.hasTotp ? 'account.totp.on' : 'account.totp.isOff')}
      below={
        (setup || codes || removing.refusal || starting.refusal) && (
          <>
            {me.hasTotp ? (
              <Refused error={removing.refusal} onCode={remove} />
            ) : setup ? (
              <div className="flex w-full min-w-0 flex-col gap-5">
                <div className="flex min-w-0 flex-col items-start gap-3">
                  <p>{t('account.totp.scan')}</p>
                  <Qr text={setup.uri} label={t('account.totp.qr')} />
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <code className="font-mono text-body break-all" dir="ltr">
                      {setup.secret}
                    </code>
                    <CopyButton
                      text={setup.secret}
                      label={t('account.copy')}
                      copied={t('errors.copied')}
                      failed={t('account.copyFailed')}
                    />
                  </div>
                </div>
                <form
                  className={`flex min-w-0 flex-col items-start gap-4 ${fieldsClass}`}
                  onSubmit={submit(confirm)}
                >
                  <Field label={t('second.code')}>
                    <Input ref={code} inputMode="numeric" autoComplete="one-time-code" />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      variant="primary"
                      loading={confirming.busy}
                      disabled={confirming.waiting}
                    >
                      {t('account.totp.confirm')}
                    </Button>
                    <Button data-cancel onClick={() => setSetup(undefined)}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                  <Refused error={confirming.refusal} />
                </form>
              </div>
            ) : (
              <Refused error={starting.refusal} />
            )}
            {codes && (
              <Once
                title={t('account.totp.codes')}
                name={t('account.totp.codes')}
                secret={codes}
                file="recovery-codes.txt"
                onClose={() => {
                  setCodes(undefined);
                  void reload();
                }}
              />
            )}
          </>
        )
      }
    >
      {me.hasTotp ? (
        <Remove
          label={t('account.totp.remove')}
          short={t('account.short.remove')}
          question={t('account.totp.removeText')}
          onConfirm={() => remove()}
        />
      ) : (
        !setup && (
          <Button loading={starting.busy} disabled={starting.waiting} onClick={start}>
            {t('account.totp.setUp')}
          </Button>
        )
      )}
    </Line>
  );
}

/** Dark on light in both themes, because readers expect it. Of the free space they need, one part is drawn. */
function Qr({ text, label }: { text: string; label: string }) {
  const grid = qr(text);
  const size = grid.length + 2;
  const path = grid
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 1} ${y + 1}h1v1h-1z` : '')))
    .join('');
  return (
    <div data-qr data-theme="light" className="rounded-row bg-surface-raised p-4">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="size-[calc(var(--space-8)*3+var(--space-2))] fill-text"
      >
        <path d={path} />
      </svg>
    </div>
  );
}
