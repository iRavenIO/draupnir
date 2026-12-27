import { Button } from '@iraven/odin-ui';
import { Link2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { KNOWN } from '../signin/ErrorPage';
import { Stated, useSend } from '../signin/shared';
import { Loaded, Refused, Remove, useDay } from './common';
import type { Me } from './common';
import { Line } from './Line';
import { IDENTITIES as PATH, type Links } from './standing';

/** Why nothing was linked at the provider, as the address says it. Another word is not shown. */
function useNotLinked() {
  const { t } = useTranslation();
  const [search] = useSearchParams();
  const code = search.get('refused');
  if (!code) return undefined;
  if (code === 'identity_taken') return t('account.identities.taken');
  if (code === 'forbidden') return t('account.identities.notLinked');
  const known = KNOWN.find((one) => one === code);
  return known ? t(`errors.${known}`) : t('account.identities.notLinked');
}

export function Identities({ me, load }: { me: Me; load: Links }) {
  const { t } = useTranslation();
  const { busy, refusal, waiting, send } = useSend();
  const day = useDay();
  const [doomed, setDoomed] = useState('');
  const remove = (id: string, code?: string) => {
    setDoomed(id);
    void send(async () => {
      await api('DELETE', `${PATH}/${id}`, code ? { body: { code } } : {});
      await load.reload();
    });
  };
  // It stands under the line whose button was pressed, or alone when that line is gone.
  const refused = refusal && (
    <Refused error={refusal} onCode={me.hasTotp ? (code) => remove(doomed, code) : undefined} />
  );
  const lost =
    !load.data?.linked.some((one) => one['id'] === doomed) &&
    !load.data?.available.some((one) => one['id'] === doomed);
  const notLinked = useNotLinked();
  const link = (id: string) => {
    setDoomed(id);
    void send(async () => {
      const answer = await api<unknown>('POST', PATH, { body: { provider: id } });
      const url = isRecord(answer) ? textOf(answer['url']) : '';
      if (!url.startsWith('https://')) throw new ApiError(200, 'internal', '');
      window.location.assign(url);
    });
  };
  return (
    <>
      {load.data === undefined ? (
        <li>
          <Loaded load={load}>{() => null}</Loaded>
        </li>
      ) : (
        load.data.linked.map((one) => {
          const provider = isRecord(one['provider']) ? one['provider'] : {};
          const name = textOf(provider['name']) || t('account.identities.removed');
          const used = day(one['last_used_at']);
          return (
            <Line
              key={textOf(one['id'])}
              icon={<Link2 />}
              title={<bdi>{name}</bdi>}
              detail={
                used ? t('account.facts.linkedUsed', { used }) : t('account.facts.linkedUnused')
              }
              below={one['id'] === doomed && refused}
            >
              <Remove
                label={t('account.identities.remove', { name })}
                short={t('account.short.unlink')}
                question={t('account.identities.removeText')}
                onConfirm={() => remove(textOf(one['id']))}
              />
            </Line>
          );
        })
      )}
      {load.data?.available.map((one) => {
        const id = textOf(one['id']);
        const name = textOf(one['name']);
        return (
          <Line
            key={id}
            icon={<Link2 />}
            title={<bdi>{name}</bdi>}
            detail={t('account.identities.isOff')}
            below={id === doomed && refusal && <Refused error={refusal} />}
          >
            <Button
              aria-label={t('account.identities.link', { name })}
              loading={busy && id === doomed}
              disabled={waiting || busy}
              onClick={() => link(id)}
            >
              {t('account.short.link')}
            </Button>
          </Line>
        );
      })}
      {notLinked && (
        <li className="p-4">
          <Stated alert words={notLinked} />
        </li>
      )}
      {refused && lost && <li className="p-4">{refused}</li>}
    </>
  );
}
