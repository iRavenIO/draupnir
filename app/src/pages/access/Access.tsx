// Who opened the person's data, and who asks to.
import { Button } from '@iraven/odin-ui';
import { Eye, LockOpen, UserRound } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { entries, Loaded, Problem, Remove, useLoad, useTime } from '../account/common';
import { Group, GroupsToCome, Inside, Line, Lines, Nothing, Sheet, Sheeted } from '../account/Line';
import { useSend } from '../signin/shared';

const PATH = '/muninn/v1/spaces/me/access';
type Entry = Record<string, unknown>;

/** The requests that wait for an answer, and the ones answered with yes. */
function readRequests(body: unknown) {
  const all = entries(body, 'requests');
  return {
    asked: all.filter((one) => one['state'] === 'asked'),
    granted: all.filter((one) => one['state'] === 'granted'),
  };
}

function readRecord(body: unknown) {
  const list = isRecord(body) ? body['records'] : undefined;
  if (!isRecord(body) || !Array.isArray(list)) {
    throw new ApiError(200, 'internal', 'The answer could not be read.');
  }
  return { records: list.filter(isRecord), next: textOf(body['next_cursor']) };
}

/** What kind of thing was opened, by the route the member used. Never what was in it. */
function kindOf({ route, query }: Entry): string {
  const path = textOf(route);
  if (query === 'sql' || path.includes('/sql/')) return 'table';
  if (query === 'search') return 'search';
  if (query === 'collection' || path.includes('/collections')) return 'collection';
  if (path.includes('/memory')) return 'memory';
  if (path.endsWith('/export')) return 'export';
  if (path.includes('{file}')) return 'file';
  if (/\/(files|changes|open|\{space\})$/.test(path)) return 'list';
  return 'other';
}

/** Who the member is, as the answer names them; the name is theirs and is only shown as text. */
function memberOf(one: Entry) {
  const member = isRecord(one['member']) ? one['member'] : {};
  const address = textOf(member['email']);
  return { id: textOf(member['id']), address, name: textOf(member['display_name']) || address };
}

/** A member as Heimdall names them; null when they cannot be named. */
type Card = { id: string; display_name: string; email: string } | null;

/** The card of a member. One that names nobody is no card: a yes is never offered on it. */
function readCard(body: unknown) {
  const card = isRecord(body) ? body : {};
  const id = textOf(card['id']);
  const display_name = textOf(card['display_name']).trim();
  const email = textOf(card['email']).trim();
  if (!id || !(display_name || email)) {
    throw new ApiError(200, 'internal', 'The answer could not be read.');
  }
  return { id, display_name, email };
}

/** Asks Heimdall for one member, once, and hands the answer up. */
function CardOf({ id, onCard }: { id: string; onCard: (id: string, card?: Card) => void }) {
  const { data, failure } = useLoad(`/heimdall/v1/members/${id}/card`, readCard);
  useEffect(() => {
    // A card of somebody else names nobody here.
    if (data) onCard(id, data.id === id ? data : null);
    else if (failure) onCard(id, null);
  }, [data, failure, id, onCard]);
  useEffect(() => () => onCard(id, undefined), [id, onCard]);
  return null;
}

const memberId = ({ member }: Entry) => (isRecord(member) ? textOf(member['id']) : '');
/** An id that can stand in a path. Any other is never asked for. */
const askable = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);

/** The entry with the member as their card says it. Any name that came with the entry is dropped. */
const named = (of: Entry, card: Card | undefined): Entry => ({
  ...of,
  member: card ?? { id: memberId(of) },
});

/** For how many whole hours a yes would hold. Nothing when the request does not say it as Muninn may. */
function hoursOf({ hours }: Entry) {
  return typeof hours === 'number' && Number.isInteger(hours) && hours >= 1 && hours <= 168
    ? hours
    : undefined;
}

/** The clock, so that "until" stays true and what ended goes while the page is open. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const Name = ({ of }: { of: string }) => <bdi className="wrap-anywhere">{of}</bdi>;

/** The member and the facts. One without a name is shown by the id: in the record its end is enough, a request (`show`) has all of it. */
function Member({
  of,
  facts,
  show,
}: {
  of: Entry;
  facts: string[];
  show?: ('name' | 'address')[];
}) {
  const { t } = useTranslation();
  const member = memberOf(of);
  const said = [...new Set((show ?? ['name']).map((key) => member[key]))].filter(Boolean);
  const id = show ? member.id : `…${member.id.slice(-6)}`;
  return (
    <>
      {t('access.member')}{' '}
      {said.length > 0 ? (
        <Name of={said.join(', ')} />
      ) : (
        <code className="font-mono text-code">{id}</code>
      )}
      {facts.map((one) => `, ${one}`).join('')}
    </>
  );
}

/** What the member wrote: under our words, marked as theirs and quoted, never a title. */
function Reason({ of }: { of: Entry }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0">
      <p className="text-text-muted">{t('access.reason')}</p>
      <blockquote className="border-s-2 border-border ps-3 wrap-anywhere">
        <bdi>
          <q>{textOf(of['reason'])}</q>
        </bdi>
      </blockquote>
    </div>
  );
}

/** A request that waits. A yes is offered only with the exact time it would hold. */
function Asked({
  of,
  card,
  now,
  disabled,
  onAnswer,
}: {
  of: Entry;
  card: Card | undefined;
  now: number;
  disabled: boolean;
  onAnswer: (body: { answer: 'yes'; hours: number } | { answer: 'no' }) => void;
}) {
  const { t } = useTranslation();
  const time = useTime();
  const title = useId();
  const hours = hoursOf(of);
  const shown = named(of, card);
  const { name } = memberOf(shown);
  // A yes needs both: for how long, and to whom.
  const yes = card ? hours : undefined;
  const until = time(new Date(now + (hours ?? 0) * 3_600_000).toISOString());
  // Neither answer is the main one: the page does not lead a person to a yes.
  return (
    <Line
      icon={<UserRound />}
      title={
        <span id={title}>
          {name ? (
            <Trans t={t} i18nKey="access.wants" components={{ who: <Name of={name} /> }} />
          ) : (
            t('access.wantsUnnamed')
          )}
        </span>
      }
      detail={<Member of={shown} show={['address']} facts={[time(of['asked_at'])]} />}
      below={
        <>
          <Reason of={of} />
          {!hours && <p>{t('access.holdsUnknown')}</p>}
          {!card && <p role="status">{t(card === null ? 'access.unnamed' : 'access.lookingUp')}</p>}
          {yes && <p>{t('access.holds', { count: yes, until })}</p>}
          <div role="group" aria-labelledby={title} className="flex flex-wrap gap-2">
            {yes && (
              <Button disabled={disabled} onClick={() => onAnswer({ answer: 'yes', hours: yes })}>
                {t('access.yes', { count: yes })}
              </Button>
            )}
            <Button disabled={disabled} onClick={() => onAnswer({ answer: 'no' })}>
              {t('access.no')}
            </Button>
          </div>
        </>
      }
    />
  );
}

export function Access() {
  const { t } = useTranslation();
  const time = useTime();
  const now = useNow();
  const requests = useLoad(`${PATH}/requests`, readRequests);
  const record = useLoad(PATH, readRecord);
  const answering = useSend();
  const looking = useSend();
  const [older, setOlder] = useState<ReturnType<typeof readRecord>[]>([]);

  const change = (method: string, path: string, body?: unknown) =>
    void answering.send(async () => {
      try {
        await api(method, `${PATH}/${path}`, body ? { body } : {});
      } finally {
        await requests.reload();
      }
    });
  const more = (cursor: string) =>
    void looking.send(async () => {
      const page = readRecord(await api<unknown>('GET', PATH, { query: { cursor } }));
      setOlder((now) => [...now, page]);
    });

  const known = requests.data;
  // One whose end cannot be read is shown: it may still be open.
  const live = known?.granted.filter((one) => !(Date.parse(textOf(one['until'])) <= now)) ?? [];
  const [cards, setCards] = useState<Record<string, Card>>({});
  const onCard = useCallback((id: string, card?: Card) => {
    setCards((all) => {
      const next = { ...all };
      if (card === undefined) delete next[id];
      else next[id] = card;
      return next;
    });
  }, []);
  const members = [...new Set([...(known?.asked ?? []), ...live].map(memberId))];
  const cardOf = (one: Entry) => (askable(memberId(one)) ? cards[memberId(one)] : null);
  // The list was read again and shows the new time; what is left to say is that no yes was given.
  const moved =
    answering.refusal?.code === 'version_conflict' &&
    isRecord(answering.refusal.details) &&
    hoursOf(answering.refusal.details) !== undefined;
  return (
    <Sheet title={t('nav.access')} text={t('access.about')}>
      {members.filter(askable).map((id) => (
        <CardOf key={id} id={id} onCard={onCard} />
      ))}
      {!known && !requests.failure ? (
        <GroupsToCome label={t('common.loading')} />
      ) : (
        <>
          {!known && (
            <Group title={t('access.asks')}>
              <Loaded load={requests}>{() => null}</Loaded>
            </Group>
          )}
          {known && known.asked.length > 0 && (
            <Group title={t('access.asks')}>
              <Lines>
                {known.asked.map((one) => {
                  const id = textOf(one['id']);
                  return (
                    <Asked
                      key={id}
                      of={one}
                      card={cardOf(one)}
                      now={now}
                      disabled={answering.busy || answering.waiting}
                      onAnswer={(body) => change('POST', `requests/${id}/answer`, body)}
                    />
                  );
                })}
              </Lines>
            </Group>
          )}
          {live.length > 0 && (
            <Group title={t('access.live')}>
              <Lines>
                {live.map((one) => {
                  const id = textOf(one['id']);
                  return (
                    <Line
                      key={id}
                      icon={<LockOpen />}
                      title={t('access.until', { when: time(one['until']) })}
                      detail={
                        <>
                          <p>
                            <Member
                              of={named(one, cardOf(one))}
                              show={['name', 'address']}
                              facts={[]}
                            />
                          </p>
                          <Reason of={one} />
                        </>
                      }
                    >
                      <Remove
                        leaves
                        label={t('access.end')}
                        short={t('account.short.end')}
                        question={t('access.endText')}
                        onConfirm={() => change('DELETE', `grants/${id}`)}
                      />
                    </Line>
                  );
                })}
              </Lines>
            </Group>
          )}
          {answering.refusal && (
            <Sheeted>
              <Inside>
                {moved ? (
                  <p role="alert">{t('access.moved')}</p>
                ) : (
                  <Problem error={answering.refusal} />
                )}
              </Inside>
            </Sheeted>
          )}
          <Group title={t('access.record')}>
            <Loaded load={record}>
              {(first) => {
                const pages = [first, ...older];
                const all = pages.flatMap((page) => page.records);
                const next = pages.at(-1)!.next;
                if (all.length === 0) {
                  return <Nothing title={t('access.none')} text={t('access.noneText')} />;
                }
                return (
                  <>
                    <Lines label={t('access.record')}>
                      {all.map((one, at) => (
                        <Line
                          key={at}
                          icon={<Eye />}
                          title={t(`access.kind.${kindOf(one)}`)}
                          detail={
                            <Member
                              of={one}
                              facts={[
                                time(one['at']),
                                ...(one['basis'] === 'consent' ? [t('access.consented')] : []),
                              ]}
                            />
                          }
                        />
                      ))}
                    </Lines>
                    {(next || looking.refusal) && (
                      <Inside>
                        <Problem error={looking.refusal} />
                        {next && (
                          <Button
                            loading={looking.busy}
                            disabled={looking.waiting}
                            onClick={() => more(next)}
                          >
                            {t('access.more')}
                          </Button>
                        )}
                      </Inside>
                    )}
                  </>
                );
              }}
            </Loaded>
          </Group>
        </>
      )}
    </Sheet>
  );
}
