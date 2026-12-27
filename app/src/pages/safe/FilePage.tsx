// One file: what is known of it, what can be done with it, and its text when it has one.
import { Button, Dialog } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { Part, useWhen } from '../account/common';
import { Download } from './Download';
import { Editor, type Draft } from './Editor';
import { Links } from './Links';
import {
  mostText,
  move,
  readBytes,
  readFile,
  readOut,
  remove,
  restore,
  type SpaceFile,
} from './muninn';
import { NameForm, useReturn } from './NameForm';
import { bytes, plain, said } from './names';
import { Preview } from './Preview';
import { textOf, type Text } from './text';
import { Versions } from './Versions';
import { asError, useRead, useWrite, Why } from './why';

export interface FilePageProps {
  file: SpaceFile;
  /** To be written as soon as it can be. */
  edit: boolean;
  onEditing: () => void;
  /** The file is what it is now; `words` say what was done. */
  onChange: (file: SpaceFile, words?: string) => void;
  /** It is not in this list any more; `undo` can be taken back. */
  onGone: (words: string, undo?: SpaceFile) => void;
  onOpen: (file: SpaceFile) => void;
  /** No control that writes is shown. */
  readOnly?: boolean;
}

/** What the text of a file is to this page: nothing at all, or bytes that are no text. */
type Found = { is: 'text'; text: Text } | { is: 'notText' } | { is: 'notShown' };

export function FilePage(props: FilePageProps) {
  const { file, edit, onEditing, onChange, onGone, onOpen, readOnly = false } = props;
  const { t, i18n } = useTranslation();
  const when = useWhen();
  const [editing, setEditing] = useState<Draft>();
  const [naming, setNaming] = useState(false);
  const { ref: editButton, back: backToEdit } = useReturn();
  const { ref: nameButton, back: backToName } = useReturn();
  const { busy, error, write, clear } = useWrite();
  const [stale, setStale] = useState<ApiError>();

  const trash = file.deleted_at !== null;
  // A list, a link or a place of the history can be older than the file. So it is asked for first,
  // and until the answer is there nothing is called the newest. What was just made is known, and a
  // file in the trash does not change there.
  const [known, setKnown] = useState(trash || edit);
  const note = file.kind === 'note';
  const shown = note || file.kind === 'text';
  const key = editing || !known ? undefined : `${file.id} ${file.version}`;
  const found = useRead<Found>(key, async (signal) => {
    if (!shown) return { is: 'notShown' };
    // A part of nothing is an error to the server.
    const read =
      file.size > 0 ? await readBytes(file, signal, mostText) : new Blob([], { type: '' });
    const text = await textOf(read, file.size);
    return text ? { is: 'text', text } : { is: 'notText' };
  });
  const out = useRead(note && !trash ? key : undefined, (signal) => readOut(file, signal));

  const text = found.value?.is === 'text' ? found.value.text : undefined;
  /** Why the note is not edited here, as a key; without a reason it can be. */
  let barred: string | undefined;
  if (text?.cut) barred = 'tooLong';
  else if (text && !text.form) barred = 'ends';
  else if (out.value?.refs.some((one) => one.how === 'stated')) barred = 'stated';
  // While it is not known whether an application attached references, nothing is written.
  const draft =
    note && !trash && !readOnly && !barred && out.value && text?.form
      ? { text: text.text, form: text.form }
      : undefined;
  const begins = edit && draft !== undefined && !editing;
  useEffect(() => {
    if (!begins) return;
    setEditing(draft);
    onEditing();
  }, [begins]);

  /** Which question about the file is the newest; an answer to another one changes nothing. */
  const newest = useRef(0);
  useEffect(() => () => void (newest.current += 1), []);
  /** The version the page shows. An answer with a lower one is older than the page. */
  const version = useRef(file.version);
  useEffect(() => void (version.current = file.version), [file.version]);
  /** The server has answered a write with the file: what is still being asked is older than that. */
  const wrote = (now: SpaceFile, words?: string) => {
    newest.current += 1;
    version.current = now.version;
    setStale(undefined);
    setKnown(true);
    onChange(now, words);
  };
  /** Asks the server what the file is now. */
  const again = async () => {
    const mine = ++newest.current;
    clear();
    setStale(undefined);
    try {
      const now = await readFile(file);
      if (mine !== newest.current) return;
      if (!now) throw new ApiError(404, 'file_not_found', '');
      // A save can end on a page of this file that was left; what it brought stays.
      if (now.version < version.current) return setKnown(true);
      onChange(now);
      setKnown(true);
      found.reload();
      out.reload();
    } catch (failed) {
      if (mine === newest.current) setStale(asError(failed));
    }
  };
  useEffect(() => {
    if (!known) void again();
  }, []);
  const load = (
    <Button className="self-start" onClick={() => void again()}>
      {t('safe.file.again')}
    </Button>
  );

  const facts = (
    <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1 text-body">
      {[
        ['size', bytes(file.size, i18n.language)],
        ['changed', when(file.changed_at)],
        ['version', String(file.version)],
      ].map(([name, value]) => (
        <div key={name} className="flex gap-2">
          <dt className="text-text-muted">{t(`safe.file.${name}`)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );

  if (editing) {
    return (
      <>
        {facts}
        <Editor
          file={file}
          start={editing}
          onSaved={(now) => wrote(now)}
          onNew={onOpen}
          onStop={(old) => {
            backToEdit();
            setEditing(undefined);
            if (!old) return;
            setKnown(false);
            void again();
          }}
        />
      </>
    );
  }
  if (!known) {
    return (
      <>
        {!stale && <p role="status">{t('common.loading')}</p>}
        <Why error={stale} />
        {stale && load}
      </>
    );
  }

  const lost = [error?.code, found.error?.code, stale?.code].some(
    (code) => code === 'version_conflict' || code === 'file_not_found',
  );
  const act = (what: string, work: (key: string) => Promise<void>) => {
    setStale(undefined);
    void write(`${what} ${file.version}`, work);
  };
  const waits = { loading: busy, labels: { loading: t('common.loading') } };

  return (
    <>
      {facts}
      {trash && (
        <div>
          <p>{t('safe.file.inTrash', { at: when(file.deleted_at) })}</p>
          <p className="text-text-muted">{t('safe.file.trashText')}</p>
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        {draft && !naming && (
          <Button ref={editButton} variant="primary" onClick={() => setEditing(draft)}>
            {t('safe.note.edit')}
          </Button>
        )}
        <Download file={file} />
        {trash ? (
          <>
            <Button
              {...waits}
              onClick={() =>
                act('restore', async (key) => {
                  await restore(file, key);
                  onGone(t('safe.done.restored'));
                })
              }
            >
              {t('safe.file.restore')}
            </Button>
            <Purge
              file={file}
              busy={busy}
              onPurge={() =>
                act('purge', async (key) => {
                  await remove(file, true, key);
                  onGone(t('safe.done.purged'));
                })
              }
            />
          </>
        ) : (
          !naming &&
          !readOnly && (
            <>
              <Button
                ref={nameButton}
                onClick={() => {
                  clear();
                  setNaming(true);
                }}
              >
                {t('safe.file.rename')}
              </Button>
              <Button
                variant="danger"
                {...waits}
                onClick={() =>
                  act('trash', async (key) => {
                    await remove(file, false, key);
                    onGone(t('safe.done.trashed'), file);
                  })
                }
              >
                {t('safe.file.delete')}
              </Button>
            </>
          )
        )}
      </div>
      {naming ? (
        <NameForm
          initial={file.path}
          help={t('safe.name.help')}
          action={t('safe.file.renameDo')}
          busy={busy}
          error={error}
          onCancel={() => {
            clear();
            backToName();
            setNaming(false);
          }}
          onName={(path) =>
            act(`name ${path}`, async (key) => {
              const now = await move(file, path, key);
              setNaming(false);
              wrote(now, t('safe.done.renamed'));
            })
          }
        />
      ) : (
        <Why write error={error} />
      )}
      <Why error={stale} />
      {lost && load}
      <Part title={t('safe.note.text')}>
        <Body file={file} found={found.value} />
        {!found.value && !found.error && <p role="status">{t('common.loading')}</p>}
        <Why error={found.error} onRetry={found.reload} />
        {note && !trash && barred && (
          <p className="text-text-muted">
            {t(`safe.note.${barred}`, { size: bytes(mostText, i18n.language) })}
          </p>
        )}
        <Why error={out.error} onRetry={out.reload} />
      </Part>
      {out.value && <Links file={file} out={out.value} onOpen={onOpen} />}
      <Versions file={file} readOnly={readOnly} onChange={wrote} onStale={() => void again()} />
    </>
  );
}

function Body({ file, found }: { file: SpaceFile; found: Found | undefined }) {
  const { t, i18n } = useTranslation();
  if (!found) return null;
  if (found.is === 'notShown') return <p>{t('safe.file.notShown')}</p>;
  if (found.is === 'notText') return <p>{t('safe.note.notText')}</p>;
  const { text, cut } = found.text;
  if (!text) return <p className="text-text-muted">{t('safe.note.empty')}</p>;
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      {file.kind === 'note' ? (
        <Preview text={text} />
      ) : (
        <pre
          dir="auto"
          className="rounded-row bg-card p-3 font-mono whitespace-pre-wrap wrap-anywhere"
        >
          {plain(text, true)}
        </pre>
      )}
      {cut && (
        <p className="text-text-muted">
          {t('safe.note.part', { size: bytes(mostText, i18n.language) })}
        </p>
      )}
    </div>
  );
}

function Purge({ file, busy, onPurge }: { file: SpaceFile; busy: boolean; onPurge: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t('safe.file.purgeTitle', { name: said(file.path) })}
      labels={{ close: t('common.close') }}
      trigger={
        <Button variant="danger" loading={busy} labels={{ loading: t('common.loading') }}>
          {t('safe.file.purge')}
        </Button>
      }
      footer={
        <>
          <Button data-cancel onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setOpen(false);
              onPurge();
            }}
          >
            {t('safe.file.purge')}
          </Button>
        </>
      }
    >
      <p>{t('safe.file.purgeText')}</p>
    </Dialog>
  );
}
