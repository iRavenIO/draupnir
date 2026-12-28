import { Button } from '@iraven/odin-ui';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isRecord } from '../../api/read';
import { useBrandName } from '../../shell/Brand';
import { Said } from './Client';
import { band, Failed, formClass, Loading, Page, Refusal, Stated, useSend } from './shared';
import { post } from './transaction';
import { useTransaction } from './useTransaction';

const SCOPES = [
  'openid',
  'email',
  'profile',
  'offline_access',
  'huginn.call',
  'muninn.user',
  'forseti.effective',
  'brokkr.index',
];
// What can change or delete something stands out.
const CHANGES = ['muninn.user'];

export function Consent() {
  const { t } = useTranslation();
  const name = useBrandName();
  const { body, failure, step, retry } = useTransaction();
  const { busy, refusal, waiting, send } = useSend();
  // Once the way back is given the answer is made: the browser is leaving.
  const [left, setLeft] = useState(false);
  const title = t('page.consent');
  if (failure) return <Failed title={title} failure={failure} onRetry={retry} />;
  if (!body) return <Loading />;

  // Only an application that is not first-party asks, and for each of those Heimdall says the host.
  const host = body.client.redirect_host;

  const answer = (allow: boolean) =>
    void send(() =>
      step(async () => {
        const next = await post('/signin/consent', { transaction: body.transaction, allow });
        if (isRecord(next) && 'redirect_to' in next) setLeft(true);
        return next;
      }),
    );

  return (
    <Page title={title} lead={t('common.accountAt', { name })}>
      <Refusal error={refusal} />
      <div className={formClass}>
        <Said words="consent.asks" value={body.client.name} />
        {host ? (
          <Said words="consent.returnTo" value={host} ltr />
        ) : (
          <Stated alert words={t('consent.noReturn')}>
            {t('consent.canRefuse')}
          </Stated>
        )}
      </div>
      {body.scopes.length ? (
        <ul className="divide-y divide-border border-y border-border">
          {body.scopes.map((scope) => (
            <li
              key={scope}
              className={`py-2 wrap-anywhere ${CHANGES.includes(scope) ? 'font-semibold' : ''}`}
            >
              {SCOPES.includes(scope) ? (
                t(`scopes.${scope.replace('.', '_')}`)
              ) : (
                <div className={`${band} bg-warning-subtle`}>
                  <p>
                    {t('consent.other')} <code>{scope}</code>
                  </p>
                  <p className="flex items-start gap-2 text-warning">
                    <TriangleAlert aria-hidden className="mt-(--space-half) size-4 shrink-0" />
                    {t('consent.unknown')}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('consent.general')}</p>
      )}
      {/* Neither is the main one: the safest answer comes first (DESIGN.md, rule 5). */}
      <div className="grid gap-3 md:grid-cols-2">
        <Button disabled={busy || waiting || left} onClick={() => answer(false)}>
          {t('consent.refuse')}
        </Button>
        <Button loading={busy} disabled={waiting || left || !host} onClick={() => answer(true)}>
          {t('consent.allow')}
        </Button>
      </div>
    </Page>
  );
}
