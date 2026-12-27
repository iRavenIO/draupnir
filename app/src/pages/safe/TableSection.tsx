// The sections of the kinds "table" and "form".
import { Button, Field, Input, Select, Skeleton } from '@iraven/odin-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { useAsk } from '../../shell/leave';
import { useSession } from '../../shell/session';
import { submit } from '../signin/shared';
import { show, type Shown } from './inputs';
import { RowForm, type Opened } from './RowForm';
import { found, query, readSchema, type Where } from './rows';
import {
  numbered,
  sameKey,
  selectByKey,
  selectPage,
  shapeOf,
  type Page,
  type Shape,
  type At,
} from './sql';
import { said, type Column, type View } from './views';
import { useRead, Why } from './why';

export const useShown = () => useWords(useSession().boot.portal.defaultLanguage);

export function useWords(fallback: string): Shown {
  const { t, i18n } = useTranslation();
  return {
    language: i18n.language,
    fallback,
    yes: t('safe.section.yes'),
    no: t('safe.section.no'),
    file: t('safe.section.aFile'),
    data: t('safe.section.data'),
  };
}

export function TableSection({ view, write }: { view: View; write: boolean }) {
  const { t } = useTranslation();
  const where: Where = { space: view.source.space ?? 'me', file: view.source.file };
  const opened = useRead(`${where.space} ${where.file}`, async (signal) => {
    const tables = await readSchema(where, signal);
    const { columns, key } = view.config;
    let shape = shapeOf(tables, view.source.table, columns, key);
    if (!shape) return { shape, twice: false };
    try {
      await query(where, numbered(shape), signal);
    } catch (error) {
      // A table without the number of a row is named by its primary key.
      if (!(error instanceof ApiError && error.code === 'sql_refused')) throw error;
      shape = shapeOf(tables, view.source.table, columns, key, true);
    }
    if (!shape || key === undefined || shape.id.includes(shape.key)) return { shape, twice: false };
    const { rows } = await query(where, sameKey(shape), signal);
    return { shape, twice: rows.length > 0 };
  });
  const shape = opened.value?.shape;
  const gone = opened.error?.status === 404 || (opened.value && !shape);
  if (gone) return <p role="status">{t('safe.section.notYet')}</p>;
  if (opened.error) return <Why error={opened.error} onRetry={opened.reload} />;
  if (!shape) return <Skeleton label={t('common.loading')} />;
  const twice = opened.value!.twice;
  const props = { view, where, shape, write: write && !twice };
  return (
    <>
      {shape.missing.length > 0 && <p role="status">{t('safe.section.missing')}</p>}
      {twice && <p role="status">{t('safe.section.sameKey')}</p>}
      {view.kind === 'form' ? <One {...props} /> : <Many {...props} />}
    </>
  );
}

interface Props {
  view: View;
  where: Where;
  shape: Shape;
  write: boolean;
}

/** The form: one row, the first or the one of a key. */
function One({ view, where, shape, write }: Props) {
  const { t } = useTranslation();
  const words = useShown();
  const [turn, setTurn] = useState(0);
  const [done, setDone] = useState('');
  const at = view.source.row;
  const read = useRead(`${turn}`, async (signal) => {
    const statement =
      at === undefined
        ? selectPage(shape, { search: '', sort: undefined, offset: 0, size: 0 })
        : selectByKey(shape, at);
    const answer = await query(where, statement, signal);
    const [first] = found(shape, answer);
    return { first, version: answer.version };
  });
  if (read.error) return <Why error={read.error} onRetry={read.reload} />;
  if (!read.value) return <Skeleton label={t('common.loading')} />;
  const { first, version } = read.value;
  // A row is made only where the first one is meant: a given key cannot be made up here.
  if (!first && (at !== undefined || !write || !shape.insert)) {
    return (
      <>
        <p>{t('safe.section.noRows')}</p>
        {write && !shape.insert && <p role="status">{t('safe.section.noKey')}</p>}
      </>
    );
  }
  return (
    <>
      <p role="status" className="empty:hidden">
        {done}
      </p>
      <RowForm
        key={turn}
        where={where}
        shape={shape}
        opened={first ? { ...first, version } : { row: {}, version }}
        words={words}
        write={write}
        files={view.source.space === undefined}
        folder={view.id}
        removable={false}
        single
        insert={at === undefined}
        // What was written is read again, so that the next save knows what is there.
        onSaved={(said) => {
          setDone(said);
          setTurn((now) => now + 1);
        }}
      />
    </>
  );
}

/** Any column of the table can give the order, also one that the section does not show. */
function sortOf(view: View, shape: Shape): Page['sort'] {
  const sort = isRecord(view.config.sort) ? view.config.sort : {};
  const name = textOf(sort['column']).toLowerCase();
  const column =
    name === 'rowid' ? shape.id[0] : shape.table.columns.find((one) => one.toLowerCase() === name);
  return column ? { column, dir: sort['dir'] === 'desc' ? 'desc' : 'asc' } : undefined;
}

function Many({ view, where, shape, write }: Props) {
  const { t } = useTranslation();
  const ask = useAsk();
  const words = useShown();
  const size = view.config.pageSize;
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState<Page>({
    search: '',
    sort: sortOf(view, shape),
    offset: 0,
    size,
  });
  const [turn, setTurn] = useState(0);
  const [open, setOpen] = useState<Opened>();
  /** Where each page before this one began: a cut answer makes a page shorter. */
  const [before, setBefore] = useState<number[]>([]);
  const [done, setDone] = useState('');
  const read = useRead(`${turn} ${JSON.stringify(page)}`, async (signal) => {
    const answer = await query(where, selectPage(shape, page), signal);
    return { rows: found(shape, answer), version: answer.version, cut: answer.truncated };
  });
  const { shown, label } = listedOf(shape, words);

  if (open) {
    return (
      <>
        <Button
          className="self-start"
          onClick={() =>
            ask(() => {
              setOpen(undefined);
              setTurn((now) => now + 1);
            })
          }
        >
          {t('safe.section.back')}
        </Button>
        <RowForm
          where={where}
          shape={shape}
          opened={open}
          words={words}
          write={write}
          files={view.source.space === undefined}
          folder={view.id}
          removable
          onSaved={(said) => {
            setDone(said);
            setOpen(undefined);
            setTurn((now) => now + 1);
          }}
        />
      </>
    );
  }

  const rows = read.value?.rows.slice(0, size) ?? [];
  const cut = read.value?.cut ?? false;
  const more = (read.value?.rows.length ?? 0) > size || (cut && rows.length > 0);
  const search = (next: Page) => {
    setBefore([]);
    setPage({ ...next, offset: 0 });
  };
  return (
    <>
      <p role="status" className="empty:hidden">
        {done}
      </p>
      <form
        role="search"
        className="flex min-w-0 flex-wrap items-end gap-2"
        onSubmit={submit(() => search({ ...page, search: typed.trim() }))}
      >
        <Field label={t('safe.section.search')}>
          <Input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </Field>
        <Field label={t('safe.section.sort')}>
          <Select
            aria-label={t('safe.section.sort')}
            labels={{ placeholder: t('safe.section.choose') }}
            options={shown.flatMap((one) => [
              { value: `asc ${one.name}`, label: t('safe.section.up', { name: label(one) }) },
              { value: `desc ${one.name}`, label: t('safe.section.down', { name: label(one) }) },
            ])}
            value={page.sort ? `${page.sort.dir} ${page.sort.column}` : ''}
            onValueChange={(value) => {
              const [dir, ...name] = value.split(' ');
              const sort = {
                column: name.join(' '),
                dir: dir === 'desc' ? 'desc' : 'asc',
              } as const;
              search({ ...page, sort });
            }}
          />
        </Field>
        <Button type="submit">{t('safe.section.searchDo')}</Button>
      </form>
      {write && !shape.insert && <p role="status">{t('safe.section.noKey')}</p>}
      {write && shape.insert && read.value && (
        <Button
          variant="primary"
          className="self-start"
          onClick={() => {
            setDone('');
            setOpen({ row: {}, version: read.value!.version });
          }}
        >
          {t('safe.section.add')}
        </Button>
      )}
      <Why error={read.error} onRetry={read.reload} />
      {!read.value && !read.error && <Skeleton label={t('common.loading')} />}
      {read.value && rows.length === 0 && <p>{t('safe.section.noRows')}</p>}
      {rows.length > 0 && (
        <RowTable
          shape={shape}
          rows={rows}
          words={words}
          onOpen={(one) => {
            setDone('');
            setOpen({ ...one, version: read.value!.version });
          }}
        />
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {before.length > 0 && (
          <Button
            onClick={() => {
              setBefore(before.slice(0, -1));
              setPage({ ...page, offset: before.at(-1)! });
            }}
          >
            {t('safe.list.before')}
          </Button>
        )}
        {more && (
          <Button
            onClick={() => {
              setBefore([...before, page.offset]);
              setPage({ ...page, offset: page.offset + rows.length });
            }}
          >
            {t('safe.list.next')}
          </Button>
        )}
      </div>
    </>
  );
}

/** The columns of the list, or the first one when none is named for it. */
function listedOf(shape: Shape, words: Shown) {
  const listed = shape.columns.filter((one) => one.inList);
  return {
    shown: listed.length ? listed : shape.columns.slice(0, 1),
    label: (column: Column) => said(column.label, words.language, words.fallback) || column.name,
  };
}

/** The rows of a table. On a narrow screen each is a card, and every value has its word before it. */
export function RowTable({
  shape,
  rows,
  words,
  onOpen,
}: {
  shape: Shape;
  rows: At[];
  words: Shown;
  onOpen: (row: At) => void;
}) {
  const { shown, label } = listedOf(shape, words);
  return (
    <table className="w-full max-md:block">
      <thead className="max-md:sr-only">
        <tr className="border-b border-border text-small text-text-muted">
          {shown.map((one) => (
            <th key={one.name} scope="col" className="py-2 pe-4 text-start font-regular">
              {label(one)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-border max-md:block">
        {rows.map((one) => (
          <tr key={JSON.stringify(one.id)} className="max-md:block max-md:py-3">
            {shown.map((column, at) => {
              const value = show(column, one.row[column.name] ?? null, words) || '-';
              return (
                <td
                  key={column.name}
                  className="min-w-0 py-2 pe-4 wrap-anywhere max-md:block max-md:py-1"
                >
                  {at === 0 ? (
                    <Button variant="quiet" className="max-w-full" onClick={() => onOpen(one)}>
                      <bdi className="truncate">{value}</bdi>
                    </Button>
                  ) : (
                    <>
                      <span className="me-2 text-text-muted md:hidden">{label(column)}</span>
                      <bdi>{value}</bdi>
                    </>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
