import { Button, Dialog, Field, Input } from '@iraven/odin-ui';
import { Copy, UserX } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '../../api/client';
import { useSession } from '../../shell/session';
import { submit, useSend } from '../signin/shared';
import { endClass, ME, Problem, Refused, save, useDraft } from './common';
import type { Me } from './common';
import { Line, Lines } from './Line';

/** The person's copy of what is kept, and the end of the account. */
export function YourAccount({ me }: { me: Me }) {
  const { t } = useTranslation();
  return (
    <Lines>
      <Export />
      <Line icon={<UserX />} title={t('account.data.end')} detail={t('account.data.endText')}>
        <Delete me={me} />
      </Line>
    </Lines>
  );
}

function Export() {
  const { t } = useTranslation();
  const { busy, refusal, waiting, send } = useSend();
  const take = () =>
    void send(async () =>
      save('account-export.json', await api<Blob>('GET', `${ME}/export`, { blob: true })),
    );
  return (
    <Line
      icon={<Copy />}
      title={t('account.data.export')}
      detail={t('account.data.exportText')}
      below={refusal && <Problem error={refusal} />}
    >
      <Button
        aria-label={t('account.data.account')}
        loading={busy}
        disabled={waiting}
        onClick={take}
      >
        {t('account.short.download')}
      </Button>
    </Line>
  );
}

function Delete({ me }: { me: Me }) {
  const { t } = useTranslation();
  const { auth } = useSession();
  const draft = useDraft('delete');
  const { busy, refusal, waiting, send } = useSend();
  const password = useRef<HTMLInputElement>(null);
  // It comes back open after the new sign-in that was asked for.
  const [open, setOpen] = useState(() => Boolean(draft.fields['address']));
  const [missing, setMissing] = useState(false);
  const typed = draft.fields['address'] ?? '';
  const same = typed.trim().toLowerCase() === me.email.toLowerCase();
  const turn = (next: boolean) => {
    setOpen(next);
    if (!next) draft.clear();
  };

  const remove = () => {
    const secret = password.current?.value;
    setMissing(me.hasPassword && !secret);
    if (!same || (me.hasPassword && !secret)) return;
    void send(async () => {
      try {
        await api('DELETE', ME, { body: secret ? { password: secret } : {} });
      } finally {
        if (password.current) password.current.value = '';
      }
      await auth.signOut();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={turn}
      title={t('account.data.delete')}
      labels={{ close: t('common.close') }}
      trigger={
        <Button variant="danger" aria-label={t('account.data.delete')}>
          {t('account.short.delete')}
        </Button>
      }
    >
      <div className="text-body">
        <p className="font-semibold">{t('account.data.lost')}</p>
        <ul className="mt-1 flex list-disc flex-col gap-1 ps-4">
          <li>{t('account.data.lostAccount')}</li>
          <li>{t('account.data.lostKeys')}</li>
          <li>{t('account.data.lostFiles')}</li>
        </ul>
      </div>
      <form className="flex min-w-0 flex-col gap-4 text-body" onSubmit={submit(remove)}>
        {me.hasPassword && (
          <Field label={t('signin.password')} error={missing ? t('signin.required') : undefined}>
            <Input ref={password} type="password" autoComplete="current-password" />
          </Field>
        )}
        <Field label={t('account.data.typeAddress', { address: me.email })}>
          <Input
            type="email"
            autoComplete="off"
            value={typed}
            onChange={(event) => draft.set('address', event.target.value)}
          />
        </Field>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button data-cancel onClick={() => turn(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="danger"
            className={endClass}
            loading={busy}
            disabled={!same || waiting}
          >
            {t('account.data.confirm')}
          </Button>
        </div>
      </form>
      <Refused error={refusal} keep={draft.keep} />
    </Dialog>
  );
}
