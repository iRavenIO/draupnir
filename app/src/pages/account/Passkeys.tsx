import { Button, Field, Input } from '@iraven/odin-ui';
import { Fingerprint } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api, ApiError } from '../../api/client';
import { textOf } from '../../api/read';
import { Stated, submit, Told, useSend } from '../signin/shared';
import { creationOptions, newCredentialJSON, passkeys } from '../signin/webauthn';
import { useUnsaved } from '../../shell/leave';
import { Loaded, needsSignIn, Refused, Remove, useDay, useDraft } from './common';
import type { Me } from './common';
import { formClass, Line } from './Line';
import { PASSKEYS as PATH, type Entries } from './standing';

/** The lines of the passkeys, in the list of the ways to sign in. */
export function Passkeys({ me, load }: { me: Me; load: Entries }) {
  const { t } = useTranslation();
  const removing = useSend();
  const day = useDay();
  const [doomed, setDoomed] = useState('');
  const remove = (id: string, code?: string) => {
    setDoomed(id);
    void removing.send(async () => {
      try {
        await api('DELETE', `${PATH}/${id}`, code ? { body: { code } } : {});
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'not_found') throw error;
      }
      await load.reload();
    });
  };
  // It stands under the line whose button was pressed, or alone when that line is gone.
  const refused = removing.refusal && (
    <Refused
      error={removing.refusal}
      onCode={
        me.hasTotp && needsSignIn(removing.refusal) ? (code) => remove(doomed, code) : undefined
      }
    />
  );
  const lost = !load.data?.some((one) => one['id'] === doomed);

  const facts = (one: Record<string, unknown>) => {
    const added = day(one['created_at']) ?? '';
    const used = day(one['last_used_at']);
    return used
      ? t('account.facts.addedUsed', { added, used })
      : t('account.facts.addedUnused', { added });
  };

  return (
    <>
      {load.data === undefined ? (
        <li>
          <Loaded load={load}>{() => null}</Loaded>
        </li>
      ) : load.data.length === 0 ? (
        <Line
          icon={<Fingerprint />}
          title={t('account.passkeys.title')}
          detail={t('account.passkeys.none')}
        />
      ) : (
        load.data.map((one) => (
          <Line
            key={textOf(one['id'])}
            icon={<Fingerprint />}
            title={<bdi>{textOf(one['name'])}</bdi>}
            detail={facts(one)}
            below={one['id'] === doomed && refused}
          >
            <Remove
              label={t('account.passkeys.remove')}
              short={t('account.short.remove')}
              question={t('account.passkeys.removeText', { name: textOf(one['name']) })}
              onConfirm={() => remove(textOf(one['id']))}
            />
          </Line>
        ))
      )}
      {refused && lost && <li className="p-4">{refused}</li>}
    </>
  );
}

/** The button of the group that adds a passkey, and the form it opens. */
export function AddPasskey({ me, load }: { me: Me; load: Entries }) {
  const { t } = useTranslation();
  const draft = useDraft('passkey');
  const adding = useSend();
  const [none, setNone] = useState(false);
  const name = draft.fields['name'] ?? '';
  useUnsaved(name ? t('safe.section.leave') : undefined);
  // Open again after a new sign-in that was asked for.
  const [open, setOpen] = useState(() => Boolean(name));

  const add = (code?: string) => {
    if (!name.trim()) return;
    setNone(false);
    void adding.send(async () => {
      const options = await api<unknown>('POST', `${PATH}/options`, {
        body: code ? { code } : {},
      });
      let credential: unknown;
      try {
        credential = newCredentialJSON(
          await navigator.credentials.create({ publicKey: creationOptions(options) }),
        );
      } catch (error) {
        if (error instanceof ApiError) throw error;
        // The window of the browser was closed, or the device refused.
        setNone(true);
        return;
      }
      await api('POST', PATH, { body: { name: name.trim(), credential } });
      draft.clear();
      await load.reload();
    });
  };
  return (
    <div className={formClass}>
      {!passkeys() ? (
        <Told>{t('account.passkeys.unsupported')}</Told>
      ) : !open ? (
        <Button onClick={() => setOpen(true)}>{t('account.passkeys.add')}</Button>
      ) : (
        <form className={formClass} onSubmit={submit(() => add())}>
          <Field label={t('account.passkeys.name')}>
            <Input value={name} onChange={(event) => draft.set('name', event.target.value)} />
          </Field>
          <Button type="submit" loading={adding.busy} disabled={adding.waiting}>
            {t('account.passkeys.add')}
          </Button>
        </form>
      )}
      {none && <Stated alert words={t('account.passkeys.notAdded')} />}
      <Refused error={adding.refusal} keep={draft.keep} onCode={me.hasTotp ? add : undefined} />
    </div>
  );
}
