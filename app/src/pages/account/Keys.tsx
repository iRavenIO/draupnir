import { Button, Checkbox, CopyButton, DatePicker, Field, Input } from '@iraven/odin-ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { useSession } from '../../shell/session';
import { submit, Told, useSend } from '../signin/shared';
import { useUnsaved } from '../../shell/leave';
import { datesOf, endOfDay, entries, Loaded, ME, reasonOf, Refused, Remove } from './common';
import { Problem, useDay, useDraft, useLoad } from './common';
import { formClass, Group, Inside, Nothing, Sheet } from './Line';
import { Once } from './Once';

const PATH = `${ME}/keys`;
const read = (body: unknown) => entries(body, 'keys');

/** What a key may do, and the word for each. `huginn.call` is what a key holds when nothing is said. */
const WORDS: Record<string, 'models' | 'data' | 'records' | 'policy' | 'skills'> = {
  'huginn.call': 'models',
  'muninn.user': 'data',
  'saga.ingest': 'records',
  'forseti.effective': 'policy',
  'brokkr.index': 'skills',
};
const PLAIN = 'huginn.call';

export function Keys() {
  const { t, i18n } = useTranslation();
  const load = useLoad(PATH, read);
  const draft = useDraft('keys');
  const making = useSend();
  const removing = useSend();
  const [secret, setSecret] = useState<string | null>(null);
  // A day that is none: without this a key with a mistyped end would be made without an end.
  const [noDay, setNoDay] = useState(false);
  const name = draft.fields['name'] ?? '';
  const until = draft.fields['until'] ?? '';
  useUnsaved(name || until ? t('safe.section.leave') : undefined);
  // The example asks for the models: without them it would lead nowhere.
  const { models, memory, records } = useSession().boot.portal;
  // A product that is off is not offered, nor one that the settings of the portal do not name.
  const offered = [models && PLAIN, memory && 'muninn.user', records && 'saga.ingest'].filter(
    (one): one is string => Boolean(one),
  );
  const kept = draft.fields['scopes']?.split(' ') ?? [PLAIN];
  const chosen = offered.filter((one) => kept.includes(one));
  const [unchosen, setUnchosen] = useState(false);
  const none = unchosen && chosen.length === 0;
  const choose = (scope: string, on: boolean) =>
    draft.set(
      'scopes',
      offered.filter((one) => (one === scope ? on : chosen.includes(one))).join(' '),
    );
  const address = `${window.location.origin}/huginn/v1/models`;
  const example = `curl -H "Authorization: Bearer $ODIN_KEY" ${address}`;

  // Switched off for new keys only: those made before work on, so the list and removal stay.
  const off = reasonOf(making.refusal) === 'user_keys_off';

  const make = () => {
    if (!name.trim() || noDay) return;
    setUnchosen(chosen.length === 0);
    if (chosen.length === 0) return;
    void making.send(async () => {
      const made = await api<unknown>('POST', PATH, {
        body: {
          name: name.trim(),
          ...(chosen.join(' ') === PLAIN ? {} : { scopes: chosen }),
          ...(until ? { expires_at: endOfDay(until) } : {}),
        },
      });
      const value = isRecord(made) ? textOf(made['secret']) : '';
      if (!value) throw new ApiError(201, 'internal', 'The answer could not be read.');
      setSecret(value);
      draft.clear();
      await load.reload();
    });
  };
  const revoke = (id: string) =>
    void removing.send(async () => {
      try {
        await api('DELETE', `${PATH}/${id}`);
      } finally {
        await load.reload();
      }
    });

  return (
    <Sheet title={t('nav.keys')} text={t('account.about.keys')}>
      <Group title={t('account.keys.yours')}>
        <Loaded load={load}>
          {(keys) =>
            keys.length === 0 ? (
              <Nothing title={t('account.keys.none')} text={t('account.keys.noneText')} />
            ) : (
              <Table keys={keys} onRevoke={revoke} />
            )
          }
        </Loaded>
        {removing.refusal && (
          <Inside>
            <Problem error={removing.refusal} />
          </Inside>
        )}
      </Group>
      <Group title={t('account.keys.new')}>
        <Inside>
          {off ? (
            <div role="status" className="w-full">
              <Told>{t('account.keys.off')}</Told>
            </div>
          ) : offered.length === 0 ? (
            <div role="status" className="w-full">
              <Told>{t('account.keys.nothingOn')}</Told>
            </div>
          ) : (
            <>
              <form className={formClass} onSubmit={submit(make)}>
                <Field label={t('account.keys.name')}>
                  <Input value={name} onChange={(event) => draft.set('name', event.target.value)} />
                </Field>
                <Field label={t('account.keys.until')}>
                  {/* The package's field takes no placeholder yet, so it is put on it here. */}
                  <div
                    ref={(box) =>
                      box?.querySelector('input')?.setAttribute('placeholder', t('date.form'))
                    }
                  >
                    <DatePicker
                      value={until}
                      min={() => new Date().toLocaleDateString('sv')}
                      locale={datesOf(i18n.language)}
                      onValueChange={(day, problem) => {
                        setNoDay(problem !== null);
                        draft.set('until', day);
                      }}
                      labels={{
                        calendar: t('date.calendar'),
                        previousMonth: t('date.previousMonth'),
                        nextMonth: t('date.nextMonth'),
                        clear: t('date.clear'),
                        today: t('date.today'),
                        chosen: t('date.chosen'),
                        example: (day) => t('date.example', { day }),
                        noSuchDay: (day) => t('date.noSuchDay', { day }),
                        tooEarly: (day) => t('date.tooEarly', { day }),
                        noOpenDay: (month) => t('date.noOpenDay', { month }),
                      }}
                    />
                  </div>
                </Field>
                <fieldset
                  className="flex w-full min-w-0 flex-col gap-2"
                  aria-describedby={none ? 'key-none' : undefined}
                >
                  <legend className="mb-2">{t('account.keys.may')}</legend>
                  {offered.map((scope) => (
                    <div key={scope} className="flex min-w-0 flex-col">
                      <Checkbox
                        label={t(`account.keys.scope.${WORDS[scope]}`)}
                        checked={chosen.includes(scope)}
                        onCheckedChange={(on) => choose(scope, on === true)}
                        aria-describedby={`key-may-${WORDS[scope]}`}
                      />
                      <p id={`key-may-${WORDS[scope]}`} className="ps-6 text-small text-text-muted">
                        {t(`account.keys.scopeText.${WORDS[scope]}`)}
                      </p>
                    </div>
                  ))}
                  {none && (
                    <p id="key-none" role="alert" className="text-small text-danger">
                      {t('account.keys.choose')}
                    </p>
                  )}
                </fieldset>
                <Button
                  type="submit"
                  variant="primary"
                  loading={making.busy}
                  disabled={making.waiting}
                >
                  {t('account.keys.make')}
                </Button>
              </form>
              <Refused error={making.refusal} keep={draft.keep} />
            </>
          )}
        </Inside>
        {chosen.includes(PLAIN) && (
          <Inside>
            <p className="text-text-muted">{t('account.keys.example')}</p>
            <pre
              dir="ltr"
              className="w-full rounded-row bg-well p-3 font-mono text-small wrap-anywhere whitespace-pre-wrap"
            >
              {example}
            </pre>
            <CopyButton
              text={example}
              label={t('account.copy')}
              copied={t('errors.copied')}
              failed={t('account.copyFailed')}
            />
          </Inside>
        )}
      </Group>
      {/* Taken out of the page when it is closed, so that the key is nowhere afterwards. */}
      {secret && (
        <Once
          title={t('account.keys.shownTitle')}
          name={t('account.keys.secret')}
          secret={secret}
          onClose={() => setSecret(null)}
        />
      )}
    </Sheet>
  );
}

/** The keys under one head. On a phone each is a block, and every fact has its word before it. */
function Table({
  keys,
  onRevoke,
}: {
  keys: Record<string, unknown>[];
  onRevoke: (id: string) => void;
}) {
  const { t } = useTranslation();
  const day = useDay();
  const never = t('account.keys.never');
  const heads = ['may', 'hint', 'added', 'expires', 'used'].map((one) => t(`account.keys.${one}`));
  // A key made before there was a list holds what a key holds when nothing is said.
  const may = (value: unknown): string[] =>
    Array.isArray(value) && value.length > 0 ? value.map(textOf).filter(Boolean) : [PLAIN];
  const facts = (one: Record<string, unknown>): ReactNode[] => [
    <ul key="may" className="inline-flex flex-col align-top md:flex">
      {may(one['scopes']).map((scope) => {
        const word = WORDS[scope];
        // A right this portal has no word for is shown by its own name.
        return <li key={scope}>{word ? t(`account.keys.scope.${word}`) : <bdi>{scope}</bdi>}</li>;
      })}
    </ul>,
    <code key="hint" className="font-mono text-code">
      {textOf(one['hint'])}
    </code>,
    day(one['created_at']) ?? '-',
    day(one['expires_at']) ?? never,
    day(one['last_used_on']) ?? never,
  ];
  return (
    // Text made large by itself does not turn the rows into blocks, so the table scrolls in its card.
    <div className="relative w-full min-w-0 md:overflow-x-auto">
      <table className="w-full max-md:block">
        <thead className="max-md:sr-only">
          <tr className="border-b border-border text-start text-small text-text-muted">
            {[t('account.keys.called'), ...heads, t('account.keys.revoke')].map((head, at) => (
              <th key={head} scope="col" className="py-2 pe-4 text-start font-regular first:ps-4">
                <span className={at > heads.length ? 'sr-only' : undefined}>{head}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border max-md:block">
          {keys.map((one) => {
            const name = textOf(one['name']);
            return (
              <tr
                key={textOf(one['id'])}
                className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:px-4 max-md:py-3"
              >
                <td className="font-semibold wrap-anywhere md:w-full md:py-3 md:ps-4 md:pe-4">
                  <bdi className="md:block md:min-w-(--width-state)">{name}</bdi>
                </td>
                {facts(one).map((fact, at) => (
                  <td key={heads[at]} className="col-start-1 text-text-muted md:py-3 md:pe-4">
                    <span className="md:hidden">{heads[at]} </span>
                    {fact}
                  </td>
                ))}
                <td className="max-md:col-start-2 max-md:row-span-6 max-md:row-start-1 whitespace-nowrap md:py-2 md:pe-4">
                  <Remove
                    label={t('account.keys.revoke')}
                    short={t('account.short.revoke')}
                    question={t('account.keys.revokeText', { name })}
                    onConfirm={() => onRevoke(textOf(one['id']))}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
