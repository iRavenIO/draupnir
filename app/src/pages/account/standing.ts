// What is read about an account, once, for the page that shows it and the judgement about it.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isRecord, textOf } from '../../api/read';
import { entries, ME, readMe, useDay, useLoad } from './common';
import { judge, type Judgement } from './judge';

export const PASSKEYS = `${ME}/passkeys`;
export const IDENTITIES = `${ME}/identities`;
export const SESSIONS = `${ME}/sessions`;

const passkeys = (body: unknown) => entries(body, 'passkeys');
// An installation before 0.5.3 does not say what can still be linked.
const identities = (body: unknown) => ({
  linked: entries(body, 'identities'),
  available: isRecord(body) && 'available' in body ? entries(body, 'available') : [],
});
const sessions = (body: unknown) => entries(body, 'sessions');

export type Entries = ReturnType<typeof useLoad<Record<string, unknown>[]>>;
export type Links = ReturnType<typeof useLoad<ReturnType<typeof identities>>>;

export function useStanding() {
  const me = useLoad(ME, readMe);
  const keys = useLoad(PASSKEYS, passkeys);
  const links = useLoad(IDENTITIES, identities);
  const devices = useLoad(SESSIONS, sessions);
  const [now] = useState(() => Date.now());

  // Nothing is judged from a part that could not be read.
  const judgement: Judgement | undefined =
    me.data && keys.data && links.data && devices.data
      ? judge(
          {
            passkeys: keys.data.length,
            password: me.data.hasPassword,
            totp: me.data.hasTotp,
            providers: links.data.linked.length,
            devices: devices.data.map((one) => ({
              current: one['current'] === true,
              lastSeen: textOf(one['last_seen_at']),
            })),
          },
          now,
        )
      : undefined;
  return { me, keys, links, devices, judgement, now };
}

/**
 * What a session is called: the application and the browser, as they call themselves, and one line of
 * facts. A part that is not known is left out, with its comma.
 */
export function useDevice() {
  const { t } = useTranslation();
  const day = useDay();
  return (one: Record<string, unknown>) => {
    const client = isRecord(one['client']) ? textOf(one['client']['name']) : '';
    const since = day(one['created_at']);
    const used = day(one['last_seen_at']) ?? '-';
    const agent =
      textOf(one['ua']) ||
      (since ? t('account.sessions.unknownSince', { since }) : t('account.sessions.unknown'));
    const facts =
      one['current'] === true
        ? client
          ? t('account.facts.here', { client })
          : t('account.facts.hereOnly')
        : client
          ? t('account.facts.seen', { client, used })
          : t('account.facts.seenOnly', { used });
    return { client, agent, facts, phone: /iOS|iPhone|Android/.test(agent) };
  };
}
