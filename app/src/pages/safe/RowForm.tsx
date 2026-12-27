// The form of one row. What is typed stays here until the server has answered that it was written.
import { Button, Dialog, Segmented } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { useUnsaved } from '../../shell/leave';
import { submit } from '../signin/shared';
import { Editor, show, type Block, type Shown } from './inputs';
import { add, change, found, query, type Where } from './rows';
import {
  deleteRow,
  insertRow,
  same,
  selectPage,
  updateRow,
  type At,
  type Row,
  type Shape,
  type Value,
} from './sql';
import { said, type Column } from './views';
import { useWrite, Why } from './why';

const FIRST = { search: '', sort: undefined, offset: 0, size: 0 };

export interface Opened {
  /** Absent for a row that is not there yet. */
  id?: Value[];
  row: Row;
  version: number;
}

export interface RowFormProps {
  where: Where;
  shape: Shape;
  opened: Opened;
  words: Shown;
  /** No control that writes is shown without it. */
  write: boolean;
  files: boolean;
  folder: string;
  removable: boolean;
  /** Only the first row of the table: a new one is written only while there is none. */
  single?: boolean;
  /** A new row can be made here. */
  insert?: boolean;
  onSaved: (words: string) => void;
  /** The preview of a section: every control that writes does nothing. */
  preview?: boolean;
}

interface Clash {
  theirs: At;
  version: number;
  /** Fields to choose between. */
  fields: string[];
  /** Fields that differ and are only shown. */
  shown: string[];
  /** It may not be the row that was opened. */
  other: boolean;
}

const empty = (value: Value | undefined) =>
  value === undefined || value === null || value === '' || value === '[]';

/** A yes or no that has to be answered stands at no, and no is an answer. */
const begun = ({ row, id }: Opened, shape: Shape): Row =>
  id
    ? row
    : {
        ...Object.fromEntries(
          shape.columns
            .filter((one) => one.required && one.input === 'yes_no')
            .map((one) => [one.name, 0]),
        ),
        ...row,
      };

/** No answer, or a fault of the server: what was sent may have been written. */
const unknown = (error: unknown) =>
  error instanceof ApiError && (error.code === 'internal' || error.status >= 500);

export function RowForm(props: RowFormProps) {
  const { where, shape, opened, words, write, files, folder, removable, onSaved } = props;
  const { single = false } = props;
  const insert = (props.insert ?? true) && shape.insert;
  const { t } = useTranslation();
  const [at, setAt] = useState(opened.id);
  const [start, setStart] = useState(() => begun(opened, shape));
  const [draft, setDraft] = useState(start);
  const [version, setVersion] = useState(opened.version);
  const [clash, setClash] = useState<Clash>();
  const [choice, setChoice] = useState<Record<string, 'mine' | 'theirs'>>({});
  const [gone, setGone] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [asks, setAsks] = useState(false);
  /** Fields that keep the row from being saved: a file on its way, or a value that is not whole. */
  const [blocked, setBlocked] = useState<Record<string, Block>>({});
  const { busy, error, write: send } = useWrite();
  const addedOn = useRef<number>(undefined);
  /** The same for every press, so that a new row is made once. */
  const [ids] = useState(() =>
    Object.fromEntries(shape.fill.map((name) => [name, crypto.randomUUID()])),
  );
  /** A new row that was sent without an answer. */
  const unsure = useRef<string>(undefined);
  const [warned, setWarned] = useState(false);
  /** Grows when other values take the place of the typed ones: the fields begin again. */
  const [round, setRound] = useState(0);
  const isNew = at === undefined || gone;
  const writable = shape.columns.filter(
    (one) => !one.readOnly && (isNew || !shape.fixed.includes(one.name)),
  );
  const changed = writable.filter((one) => !same(draft[one.name], start[one.name]));
  const uploading = Object.values(blocked).includes('upload');
  const held = changed.length > 0 || Object.keys(blocked).length > 0;
  useUnsaved(write && held && !props.preview ? t('safe.section.leave') : undefined);
  const label = (column: Column) =>
    said(column.label, words.language, words.fallback) || column.name;

  const block = (name: string, why: Block | undefined) =>
    setBlocked((now) => {
      const next = { ...now };
      if (why) next[name] = why;
      else delete next[name];
      return next;
    });

  const clashed = (theirs: At, now: number, first: boolean) => {
    const touched = changed.map((one) => one.name);
    const differs = shape.read.filter((name) => !same(theirs.row[name], start[name]));
    const other =
      !first && differs.some((name) => !touched.includes(name) || shape.fixed.includes(name));
    const against = first || other ? draft : start;
    setChoice({});
    setClash({
      theirs,
      version: now,
      fields: touched.filter(
        (name) => !shape.fixed.includes(name) && !same(theirs.row[name], against[name]),
      ),
      shown: first
        ? // A key is not changed in a row that is there: what was typed for it is said to stay out.
          touched.filter(
            (name) => shape.fixed.includes(name) && !same(theirs.row[name], draft[name]),
          )
        : differs.filter((name) => !touched.includes(name) || shape.fixed.includes(name)),
      other,
    });
  };

  const save = () => {
    if (props.preview) return;
    if (Object.keys(blocked).length) return;
    const lacks = writable
      .filter((one) => one.required && empty(draft[one.name]))
      .map((one) => one.name);
    setMissing(lacks);
    if (lacks.length || (!isNew && !changed.length)) return;
    if (isNew && !insert) return;
    const values: Row = Object.fromEntries(
      (isNew ? writable : changed).map((one) => [one.name, draft[one.name] ?? null]),
    );
    if (isNew) {
      const statement = insertRow(shape, { ...ids, ...values }, single);
      const of = JSON.stringify(statement);
      // Another text after a save without an answer could make a second row.
      if (!single && unsure.current !== undefined && unsure.current !== of && !warned) {
        return setWarned(true);
      }
      void send(`${of} ${version}`, async (key) => {
        let written: boolean;
        try {
          const base = addedOn.current ?? version;
          written = await add(where, shape, base, statement, key, (next) => {
            addedOn.current = next;
          });
        } catch (failed) {
          if (unknown(failed)) unsure.current = of;
          throw failed;
        }
        addedOn.current = undefined;
        unsure.current = undefined;
        if (written) return onSaved(t('safe.section.saved'));
        if (!single) throw new ApiError(409, 'version_conflict', '');
        // Somebody made the first row meanwhile: it is shown beside what was typed.
        const now = await query(where, selectPage(shape, FIRST));
        const [theirs] = found(shape, now);
        if (!theirs) throw new ApiError(409, 'version_conflict', '');
        clashed(theirs, now.version, true);
      });
      return;
    }
    const build = (read: At) => updateRow(shape, read, values);
    void send(`${JSON.stringify(build({ id: at, row: start }))} ${version}`, async (key) => {
      const read = { id: at, row: start };
      const outcome = await change(where, shape, read, version, build, key);
      if (outcome.is === 'gone') return setGone(true);
      if (outcome.is === 'clash') return clashed(outcome.theirs, outcome.version, false);
      setStart(draft);
      onSaved(t('safe.section.saved'));
    });
  };

  /** Takes what the person chose, on top of what is there now. Nothing is written yet. */
  const settle = () => {
    if (!clash) return;
    const next: Row = { ...clash.theirs.row };
    for (const { name } of changed) {
      if (shape.fixed.includes(name)) continue;
      if (!clash.fields.includes(name) || choice[name] === 'mine') next[name] = draft[name] ?? null;
    }
    setAt(clash.theirs.id);
    setStart(clash.theirs.row);
    setDraft(next);
    setVersion(clash.version);
    setGone(false);
    setBlocked({});
    setRound(round + 1);
    setClash(undefined);
  };

  const remove = () => {
    setAsks(false);
    if (props.preview) return;
    const build = (read: At) => deleteRow(shape, read);
    const read = { id: at!, row: start };
    void send(`${JSON.stringify(build(read))} ${version}`, async (key) => {
      const outcome = await change(where, shape, read, version, build, key);
      if (outcome.is === 'clash') {
        // What is there now is shown before anybody takes it away.
        setStart(outcome.theirs.row);
        setDraft(outcome.theirs.row);
        setVersion(outcome.version);
        setBlocked({});
        setRound(round + 1);
        return setMissing(['__changed']);
      }
      setDraft(start);
      onSaved(t('safe.section.deleted'));
    });
  };

  return (
    <form
      noValidate
      className="flex w-full max-w-(--width-read) min-w-0 flex-col gap-4"
      onSubmit={submit(save)}
    >
      {gone && <p role="alert">{t('safe.section.gone')}</p>}
      {missing.includes('__changed') && <p role="alert">{t('safe.section.changedNotDeleted')}</p>}
      {isNew && !shape.insert && <p role="status">{t('safe.section.noKey')}</p>}
      {shape.columns.map((column) =>
        write && !column.readOnly && (isNew || !shape.fixed.includes(column.name)) ? (
          <Editor
            key={`${column.name} ${round}`}
            column={column}
            value={draft[column.name] ?? null}
            onChange={(value) => {
              setDraft((now) => ({ ...now, [column.name]: value }));
            }}
            words={words}
            disabled={busy}
            error={missing.includes(column.name) ? t('safe.section.needed') : undefined}
            folder={folder}
            files={files}
            exact={!/REAL|FLOA|DOUB/i.test(shape.table.types?.[column.name] ?? '')}
            onBlock={(why) => block(column.name, why)}
          />
        ) : (
          <dl key={column.name} className="min-w-0">
            <dt className="text-text-muted">{label(column)}</dt>
            <dd className="wrap-anywhere whitespace-pre-wrap">
              <bdi>{show(column, draft[column.name] ?? null, words) || '-'}</bdi>
            </dd>
          </dl>
        ),
      )}
      {clash && (
        <section role="alert" className="flex flex-col gap-3 rounded-card bg-warning-subtle p-4">
          <p>{t('safe.section.clash')}</p>
          {clash.other && <p>{t('safe.section.otherRow')}</p>}
          {clash.shown.some((name) => shape.fixed.includes(name)) && (
            <p>{t('safe.section.keyKept')}</p>
          )}
          {clash.shown.map((name) => {
            const column = shape.columns.find((one) => one.name === name);
            const written = (value: Value | undefined) =>
              (column ? show(column, value ?? null, words) : String(value ?? '')) || '-';
            return (
              <dl key={name} className="min-w-0">
                <dt className="font-semibold">{column ? label(column) : name}</dt>
                <dd className="wrap-anywhere">
                  {t('safe.section.mine')} <bdi>{written(draft[name])}</bdi>
                </dd>
                <dd className="wrap-anywhere">
                  {t('safe.section.theirs')} <bdi>{written(clash.theirs.row[name])}</bdi>
                </dd>
              </dl>
            );
          })}
          {clash.fields.map((name) => {
            const column = shape.columns.find((one) => one.name === name)!;
            const mine = show(column, draft[name] ?? null, words) || '-';
            const theirs = show(column, clash.theirs.row[name] ?? null, words) || '-';
            return (
              <fieldset key={name} className="flex min-w-0 flex-col gap-2">
                <legend className="font-semibold">{label(column)}</legend>
                <p className="wrap-anywhere">
                  {t('safe.section.mine')} <bdi>{mine}</bdi>
                </p>
                <p className="wrap-anywhere">
                  {t('safe.section.theirs')} <bdi>{theirs}</bdi>
                </p>
                <Segmented
                  label={label(column)}
                  options={[
                    { value: 'mine', label: t('safe.section.takeMine') },
                    { value: 'theirs', label: t('safe.section.takeTheirs') },
                  ]}
                  value={choice[name] ?? ''}
                  onValueChange={(value) =>
                    setChoice((now) => ({ ...now, [name]: value === 'mine' ? 'mine' : 'theirs' }))
                  }
                />
              </fieldset>
            );
          })}
          <Button
            className="self-start"
            disabled={clash.fields.some((name) => !choice[name])}
            onClick={settle}
          >
            {t('safe.section.chosen')}
          </Button>
        </section>
      )}
      <Why write error={error} />
      <p role="status" className="empty:hidden">
        {uploading && t('safe.section.uploading')}
      </p>
      {warned && <p role="alert">{t('safe.section.twice')}</p>}
      {write && !clash && (insert || !isNew) && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={Object.keys(blocked).length > 0}
            labels={{ loading: t('common.loading') }}
          >
            {t('safe.section.save')}
          </Button>
          {removable && !isNew && (
            <Button disabled={busy || uploading} onClick={() => setAsks(true)}>
              {t('safe.section.delete')}
            </Button>
          )}
        </div>
      )}
      <Dialog
        open={asks}
        onOpenChange={setAsks}
        title={t('safe.section.deleteTitle')}
        description={t('safe.section.deleteText')}
        labels={{ close: t('common.close') }}
        footer={
          <>
            <Button data-cancel onClick={() => setAsks(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={remove}>
              {t('safe.section.delete')}
            </Button>
          </>
        }
      />
    </form>
  );
}
