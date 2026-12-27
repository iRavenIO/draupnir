// What was remembered about the person. The list of the server
// has no texts, so each item that is shown is asked for.
import {
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
} from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { useCancel } from '../../shell/leave';
import { useSession } from '../../shell/session';
import { datesOf } from '../account/common';
import { submit } from '../signin/shared';
import { said, type View } from './views';
import { asError, useWrite, Why } from './why';

export interface Item {
  id: string;
  at: string;
  author: string;
  kind: string;
  version: number;
  text: string;
}

const PAGE = 20;

const itemOf = (value: unknown): Item => {
  const one = isRecord(value) ? value : {};
  return {
    id: textOf(one['id']),
    at: textOf(one['at']),
    author: textOf(one['author']),
    kind: textOf(one['kind']),
    version: typeof one['version'] === 'number' ? one['version'] : 0,
    text: textOf(one['text']),
  };
};

function memory(space: string) {
  const base = `/muninn/v1/spaces/${encodeURIComponent(space)}/memory`;
  const one = (id: string) => `${base}/${encodeURIComponent(id)}`;
  async function page(after: string | undefined, limit: number, kind?: string) {
    const body = await api<unknown>('GET', base, { query: { after, limit, kind } });
    if (!isRecord(body) || !Array.isArray(body['items'])) {
      throw new ApiError(200, 'internal', 'The answer could not be read.');
    }
    const items = body['items'].map(itemOf).filter((item) => /^[A-Za-z0-9_-]+$/.test(item.id));
    return { items, after: textOf(body['next_after']) || undefined };
  }
  return {
    page,
    one: (id: string) => api<unknown>('GET', one(id)).then(itemOf),
    /**
     * A page with its texts. One that is gone meanwhile is left out. It reads on while a page has
     * only other kinds, so that an empty answer is the end.
     */
    async full(after: string | undefined, kinds: string[]) {
      let from = after;
      let found: Item[];
      let next: string | undefined;
      do {
        const listed = await page(from, PAGE, kinds.length === 1 ? kinds[0] : undefined);
        found = listed.items.filter((item) => !kinds.length || kinds.includes(item.kind));
        next = from = listed.after;
      } while (!found.length && next);
      const items = await Promise.all(
        found.map((item) =>
          api<unknown>('GET', one(item.id)).then(itemOf, (error: unknown) => {
            if (error instanceof ApiError && error.status === 404) return undefined;
            throw error;
          }),
        ),
      );
      return { items: items.filter((item) => item !== undefined), after: next };
    },
    async recall(q: string, kinds: string[]) {
      const body = await api<unknown>('POST', `${base}/recall`, {
        body: { q, k: 50, ...(kinds.length && { kinds }) },
      });
      if (!isRecord(body) || !Array.isArray(body['items'])) {
        throw new ApiError(200, 'internal', 'The answer could not be read.');
      }
      return body['items'].map(itemOf);
    },
    /** Every id of the kinds that are shown. */
    async every(kinds: string[]) {
      const ids: string[] = [];
      let after: string | undefined;
      do {
        const next = await page(after, 100);
        ids.push(
          ...next.items.filter((i) => !kinds.length || kinds.includes(i.kind)).map((i) => i.id),
        );
        after = next.after;
      } while (after);
      return ids;
    },
    async forget(id: string) {
      try {
        await api('DELETE', one(id));
      } catch (error) {
        // Gone already is what was wanted.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    add: (text: string, kind: string, key: string) =>
      api<unknown>('POST', base, { body: { text, kind }, idempotencyKey: key }),
    change: (item: Item, text: string, key: string) =>
      api<unknown>('PATCH', one(item.id), {
        body: { base: item.version, text },
        idempotencyKey: key,
      }),
  };
}

/** The items in their groups, by kind or by month. */
export function MemoryItems({
  items: all,
  groupBy,
  word,
  me,
  actions,
}: {
  items: Item[];
  groupBy: 'kind' | 'month';
  word: (kind: string) => string;
  me: string;
  actions?: ((item: Item) => React.ReactNode) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const day = (at: string, form: Intl.DateTimeFormatOptions) => {
    const on = new Date(at);
    return Number.isNaN(on.getTime()) ? '' : on.toLocaleDateString(datesOf(i18n.language), form);
  };
  const groups = new Map<string, Item[]>();
  for (const item of all) {
    const group =
      groupBy === 'month' ? day(item.at, { month: 'long', year: 'numeric' }) : word(item.kind);
    groups.set(group, [...(groups.get(group) ?? []), item]);
  }
  return [...groups].map(([group, items]) => (
    <section key={group} className="flex min-w-0 flex-col gap-2">
      <h2 className="font-display text-dialog font-bold wrap-anywhere">{group}</h2>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.id} className="flex min-w-0 flex-col gap-1 py-3">
            <p className="wrap-anywhere whitespace-pre-wrap">
              <bdi>{item.text}</bdi>
            </p>
            <p className="flex flex-wrap gap-x-3 text-small text-text-muted">
              <span>{day(item.at, {})}</span>
              <span>
                {t(item.author === me ? 'safe.section.byYou' : 'safe.section.byAssistant')}
              </span>
            </p>
            {actions?.(item)}
          </li>
        ))}
      </ul>
    </section>
  ));
}

export function MemorySection({ view, write }: { view: View; write: boolean }) {
  const { t, i18n } = useTranslation();
  const { state, boot } = useSession();
  const me = state.status === 'signed_in' ? state.user.id : '';
  const { kinds, labels, groupBy, canAdd } = view.config;
  const routes = memory(view.source.space ?? 'me');
  const add = write && canAdd;
  const [loaded, setLoaded] = useState<{ items: Item[]; after: string | undefined }>();
  const [matches, setMatches] = useState<Item[]>();
  const [typed, setTyped] = useState('');
  const [failed, setFailed] = useState<ApiError>();
  const [done, setDone] = useState('');
  /** What was forgotten here: no answer that was on its way brings it back. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState<Item>();
  const [all, setAll] = useState<'first' | 'second'>();
  const [count, setCount] = useState<{ n: number; of: number }>();
  const [editing, setEditing] = useState<{
    item?: Item;
    text: string;
    kind: string;
    /** What somebody else wrote meanwhile. */
    theirs?: string;
  }>();
  const newest = useRef(0);
  const searched = useRef(0);
  const { busy, error, write: send, clear } = useWrite();
  const dirty = editing !== undefined && editing.text !== (editing.item?.text ?? '');
  const cancel = useCancel(dirty ? t('safe.section.leave') : undefined);

  const load = async (after?: string) => {
    const mine = ++newest.current;
    setFailed(undefined);
    try {
      const next = await routes.full(after, kinds);
      if (mine !== newest.current) return;
      setLoaded((now) => ({
        items: after ? [...(now?.items ?? []), ...next.items] : next.items,
        after: next.after,
      }));
    } catch (failure) {
      if (mine === newest.current) setFailed(asError(failure));
    }
  };
  useEffect(() => {
    void load();
    return () => void (newest.current += 1);
  }, []);

  const word = (kind: string) =>
    said(labels[kind] ?? {}, i18n.language, boot.portal.defaultLanguage) || kind;
  const shown = (matches ?? loaded?.items ?? []).filter((item) => !gone.has(item.id));
  const forget = (item: Item) => {
    setAsked(undefined);
    setDone('');
    void send(`forget ${item.id}`, async () => {
      await routes.forget(item.id);
      setGone((now) => new Set(now).add(item.id));
      // Nothing of it stays, also not in the field where it was being changed.
      setEditing((now) => (now?.item?.id === item.id ? undefined : now));
      setDone(t('safe.section.forgot'));
    });
  };

  const forgetAll = () => {
    setAll(undefined);
    setDone('');
    setMatches(undefined);
    // A new item that is being typed is not one of those that are forgotten.
    setEditing((now) => (now?.item ? undefined : now));
    void send('forget all', async () => {
      const ids = await routes.every(kinds);
      let n = 0;
      try {
        for (const id of ids) {
          setCount({ n, of: ids.length });
          await routes.forget(id);
          setGone((now) => new Set(now).add(id));
          n += 1;
        }
        setDone(t('safe.section.forgotAll', { n, count: n }));
      } catch (failure) {
        setDone(t('safe.section.forgotSome', { n, of: ids.length }));
        throw failure;
      } finally {
        setCount(undefined);
        await load();
      }
    });
  };

  const keep = () => {
    if (!editing || !editing.text.trim()) return;
    const { item, text, kind } = editing;
    void send(`${item?.id ?? 'new'} ${item?.version} ${kind} ${text}`, async (key) => {
      let saved: Item;
      try {
        saved = itemOf(await (item ? routes.change(item, text, key) : routes.add(text, kind, key)));
      } catch (error) {
        if (!item || !(error instanceof ApiError && error.code === 'version_conflict')) throw error;
        // Both are shown, and the next save stands on the new version.
        const fresh = await routes.one(item.id);
        setEditing((now) => now && { ...now, item: fresh, theirs: fresh.text });
        return load();
      }
      // What was typed since the press stays, and is not saved: the next press changes the item.
      setEditing((now) =>
        now && (now.text !== text || now.kind !== kind) ? { ...now, item: saved } : undefined,
      );
      setMatches(undefined);
      setDone(t('safe.section.saved'));
      await load();
    });
  };

  return (
    <>
      <p role="status" className="empty:hidden">
        {count ? t('safe.section.forgetting', count) : done}
      </p>
      <form
        role="search"
        className="flex min-w-0 flex-wrap items-end gap-2"
        onSubmit={submit(() => {
          const q = typed.trim();
          if (!q) {
            searched.current += 1;
            return setMatches(undefined);
          }
          setFailed(undefined);
          const mine = ++searched.current;
          routes.recall(q, kinds).then(
            (items) => mine === searched.current && setMatches(items),
            (failure) => mine === searched.current && setFailed(asError(failure)),
          );
        })}
      >
        <Field label={t('safe.section.search')}>
          <Input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </Field>
        <Button type="submit">{t('safe.section.searchDo')}</Button>
      </form>
      {add && !editing && (
        <Button
          variant="primary"
          className="self-start"
          onClick={() => {
            clear();
            setEditing({ text: '', kind: kinds[0] ?? 'fact' });
          }}
        >
          {t('safe.section.add')}
        </Button>
      )}
      {editing && (
        <form className="flex w-full max-w-(--width-read) flex-col gap-3" onSubmit={submit(keep)}>
          {editing.theirs !== undefined && (
            <div role="alert">
              <p>{t('safe.section.theirText')}</p>
              <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
                {editing.theirs}
              </p>
            </div>
          )}
          <Field label={t('safe.section.text')}>
            <Textarea
              dir="auto"
              rows={4}
              maxLength={16000}
              value={editing.text}
              onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            />
          </Field>
          {!editing.item && kinds.length > 1 && (
            <Field label={t('safe.section.kind')}>
              <Select
                aria-label={t('safe.section.kind')}
                options={kinds.map((kind) => ({ value: kind, label: word(kind) }))}
                value={editing.kind}
                onValueChange={(kind) => setEditing({ ...editing, kind })}
              />
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" loading={busy}>
              {t('safe.section.save')}
            </Button>
            <Button disabled={busy} onClick={() => cancel(() => setEditing(undefined))}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
      <Why write error={error} />
      <Why error={failed} onRetry={() => void load()} />
      {!loaded && !failed && <Skeleton label={t('common.loading')} />}
      {loaded && shown.length === 0 && (matches || !loaded.after) && (
        <p>{t('safe.section.noMemory')}</p>
      )}
      <MemoryItems
        items={shown}
        groupBy={groupBy}
        word={word}
        me={me}
        actions={
          write
            ? (item) => (
                <div className="flex flex-wrap gap-2">
                  {add && (
                    <Button
                      disabled={busy || editing !== undefined}
                      onClick={() => {
                        clear();
                        setEditing({ item, text: item.text, kind: item.kind });
                      }}
                    >
                      {t('safe.section.change')}
                    </Button>
                  )}
                  <Button disabled={busy} onClick={() => setAsked(item)}>
                    {t('safe.section.forget')}
                  </Button>
                </div>
              )
            : undefined
        }
      />
      {!matches && loaded?.after && (
        <Button className="self-start" onClick={() => void load(loaded.after)}>
          {t('safe.list.next')}
        </Button>
      )}
      {write && (shown.length > 0 || (!matches && loaded?.after)) && (
        <Button className="self-start" disabled={busy} onClick={() => setAll('first')}>
          {t('safe.section.forgetAll')}
        </Button>
      )}
      <Dialog
        open={asked !== undefined}
        onOpenChange={() => setAsked(undefined)}
        title={t('safe.section.forgetTitle')}
        description={t('safe.section.forgetText')}
        labels={{ close: t('common.close') }}
        footer={
          <>
            <Button data-cancel onClick={() => setAsked(undefined)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => asked && forget(asked)}>
              {t('safe.section.forget')}
            </Button>
          </>
        }
      />
      <ConfirmDialog
        open={all === 'first'}
        onOpenChange={(open) => !open && setAll((now) => (now === 'first' ? undefined : now))}
        title={t('safe.section.forgetAll')}
        description={t('safe.section.forgetAllText')}
        name={t('safe.section.word')}
        onConfirm={() => setAll('second')}
        labels={{
          prompt: (word) => t('safe.section.type', { word }),
          confirm: t('safe.section.further'),
          cancel: t('common.cancel'),
          close: t('common.close'),
        }}
      />
      <Dialog
        open={all === 'second'}
        onOpenChange={() => setAll(undefined)}
        title={t('safe.section.sureTitle')}
        description={t('safe.section.sureText')}
        labels={{ close: t('common.close') }}
        footer={
          <>
            <Button data-cancel onClick={() => setAll(undefined)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={forgetAll}>
              {t('safe.section.forgetAllDo')}
            </Button>
          </>
        }
      />
    </>
  );
}
