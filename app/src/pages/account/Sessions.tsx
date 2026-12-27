import { Laptop, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { api } from '../../api/client';
import { textOf } from '../../api/read';
import { useSend } from '../signin/shared';
import { Loaded, Problem, Remove } from './common';
import { Inside, Line, Lines } from './Line';
import { useDevice, SESSIONS as PATH, type Entries } from './standing';

export function Sessions({ load }: { load: Entries }) {
  const { t } = useTranslation();
  const { refusal, send } = useSend();
  const device = useDevice();
  const end = (path: string) =>
    void send(async () => {
      try {
        await api('DELETE', path);
      } finally {
        await load.reload();
      }
    });
  return (
    <>
      <Loaded load={load}>
        {(sessions) => (
          <>
            <Lines label={t('nav.sessions')}>
              {sessions.map((one) => {
                const { client, agent, facts, phone } = device(one);
                const Icon = phone ? Smartphone : Laptop;
                return (
                  <Line
                    key={textOf(one['id'])}
                    icon={<Icon />}
                    title={<bdi>{agent}</bdi>}
                    detail={facts}
                  >
                    {one['current'] !== true && (
                      <Remove
                        leaves
                        label={t('account.sessions.end')}
                        short={t('account.short.end')}
                        question={t('account.sessions.endText', { name: `${client} (${agent})` })}
                        onConfirm={() => end(`${PATH}/${textOf(one['id'])}`)}
                      />
                    )}
                  </Line>
                );
              })}
            </Lines>
            <Inside>
              <p className="text-text-muted">{t('account.sessions.odd')}</p>
              {sessions.some((one) => one['current'] !== true) && (
                <Remove
                  leaves
                  label={t('account.sessions.endAll')}
                  question={t('account.sessions.endAllText')}
                  onConfirm={() => end(PATH)}
                />
              )}
            </Inside>
          </>
        )}
      </Loaded>
      {refusal && (
        <Inside>
          <Problem error={refusal} />
        </Inside>
      )}
    </>
  );
}
