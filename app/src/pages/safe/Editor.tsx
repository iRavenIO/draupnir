// A note that is written. Nothing is saved but by a press, every save says on which version it was
// made, and a text that somebody else saved meanwhile is never written over without a question.
import { Button, Field, Textarea } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ApiError } from '../../api/client';
import { useAsk, useUnsaved } from '../../shell/leave';
import { merge } from './merge';
import { mostText, overwrite, readBytes, readFile, readOut, type SpaceFile } from './muninn';
import { plain } from './names';
import { NewNote } from './NewNote';
import { Preview } from './Preview';
import { bytesOf, textOf, type Form } from './text';
import { asError, clashOf, useWrite, Why } from './why';

export interface Draft {
  text: string;
  form: Form;
}

type Clash =
  | { is: 'merged' | 'hidden' | 'stated'; version: number }
  | { is: 'both'; version: number; theirs: Draft }
  | { is: 'gone' };

export interface EditorProps {
  file: SpaceFile;
  /** The text of this version of the file. */
  start: Draft;
  onSaved: (file: SpaceFile) => void;
  /** `stale`: the page knows an older file than the server. */
  onStop: (stale: boolean) => void;
  onNew: (file: SpaceFile) => void;
}

/** What somebody else saved, as far as it can be put beside the person's own text. */
async function readTheirs(
  file: { id: string; space?: string | undefined },
  version: number,
): Promise<Clash & { version: number }> {
  // An answer that does not come is not "no references": it goes on as an error.
  const { refs } = await readOut(file);
  if (refs.some((one) => one.how === 'stated')) return { is: 'stated', version };
  // One byte more than a note may have says that it is longer.
  const read = await readBytes({ ...file, version }, undefined, mostText + 1);
  const theirs = await textOf(read, read.size);
  if (!theirs?.form || theirs.cut) return { is: 'hidden', version };
  return { is: 'both', version, theirs: { text: theirs.text, form: theirs.form } };
}

/** Whether an error leaves it open what became of a write. A refusal does not: nothing was done. */
const isOpen = (error: unknown) => {
  const { status, code } = asError(error);
  return (status < 400 || status >= 500) && code !== 'space_not_made';
};

/** The file as it is now, when a save on the version `on` without a clear answer did arrive. */
async function arrived(file: SpaceFile, on: number, text: string): Promise<SpaceFile | undefined> {
  try {
    const now = await readFile(file);
    if (!now || now.version <= on) return undefined;
    const found = await readTheirs(file, now.version);
    return found.is === 'both' && found.theirs.text === text ? now : undefined;
  } catch {
    return undefined;
  }
}

export function Editor({ file, start, onSaved, onStop, onNew }: EditorProps) {
  const { t } = useTranslation();
  const ask = useAsk();
  const [base, setBase] = useState({ version: file.version, ...start });
  const [text, setText] = useState(start.text);
  const [form, setForm] = useState(start.form);
  // What the field holds now, for an answer that comes while the person writes on.
  const now = useRef(start.text);
  /** The texts of saves that ended without a clear answer: the server may hold one of them. */
  const lost = useRef<string[]>([]);
  const [open, setOpen] = useState(false);
  const settle = () => {
    lost.current = [];
    setOpen(false);
  };
  const [making, setMaking] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const [saved, setSaved] = useState<number>();
  const [clash, setClash] = useState<Clash>();
  const [unread, setUnread] = useState<ApiError>();
  const [naming, setNaming] = useState(false);
  const [previews, setPreviews] = useState(false);
  const { busy, error, write, clear } = useWrite();
  useEffect(() => field.current?.focus(), []);
  // A save that is on its way is open too: the server may hold its text already, whatever is done here meanwhile.
  const sent = open || busy;
  // While a save is open, the first text again is a change too: the server may hold another one.
  const unsaved = sent || text !== base.text;
  const words = t(sent ? 'safe.note.leaveOpen' : 'safe.note.leave');
  const release = useUnsaved(unsaved ? words : undefined);

  const put = (next: string) => {
    now.current = next;
    setText(next);
  };

  /** `on` is the version that the refused save named, `version` the newest one there is. */
  const collide = async (on: number, version: number) => {
    if (version <= on) return setClash({ is: 'gone' });
    const found = await readTheirs(file, version);
    // There is a newer version, so an open save has arrived by now or never will.
    const own = lost.current;
    settle();
    if (found.is !== 'both') return setClash(found);
    const { theirs } = found;
    if (own.includes(theirs.text) || theirs.text === now.current) {
      // It is the person's own save, whose answer never came, or the very same text of somebody
      // else. What was typed since is not in it.
      setBase({ version, ...theirs });
      setClash(undefined);
      return setSaved(version);
    }
    const both = merge(base.text, now.current, theirs.text);
    if (both === undefined) return setClash(found);
    put(both);
    setForm(theirs.form);
    setBase({ version, ...theirs });
    setClash({ is: 'merged', version });
  };

  const save = (on: number) => {
    const sent = text;
    setSaved(undefined);
    setUnread(undefined);
    void write(`${on} ${form.mark}${form.end}${sent}`, async (key) => {
      let next: SpaceFile;
      try {
        next = await overwrite(
          { id: file.id, base: on, space: file.space },
          bytesOf(sent, form),
          key,
        );
      } catch (failed) {
        const met = clashOf(failed);
        if (met) {
          // The key belongs to a save that was refused; the next one is another.
          try {
            return await collide(on, met.file === file.id ? met.version : 0);
          } catch (unknown) {
            // The save was refused, and what stands in its way could not be read.
            return setUnread(asError(unknown));
          }
        }
        if (!isOpen(failed)) throw failed;
        lost.current = [...lost.current, sent];
        setOpen(true);
        const found = await arrived(file, on, sent);
        if (!found) throw failed;
        next = found;
      }
      settle();
      setBase({ version: next.version, text: sent, form });
      setClash(undefined);
      setSaved(next.version);
      onSaved(next);
    });
  };

  const take = (version: number, theirs: Draft) => {
    put(theirs.text);
    setForm(theirs.form);
    setBase({ version, ...theirs });
    setClash(undefined);
    clear();
    field.current?.focus();
  };

  const barred = clash?.is === 'stated';
  const asks = clash?.is === 'both' || clash?.is === 'hidden';
  const asNew = clash?.is === 'gone' || barred;
  const stale = sent || Boolean(clash ?? unread) || base.version !== file.version;

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-3">
      {clash && <Said clash={clash} />}
      <div className="w-full min-w-0">
        <Field label={t('safe.note.field')}>
          <Textarea
            ref={field}
            dir="auto"
            rows={16}
            value={text}
            readOnly={making}
            className="resize-y font-mono"
            onChange={(event) => {
              put(event.target.value);
              setSaved(undefined);
            }}
          />
        </Field>
      </div>
      {clash?.is === 'both' && (
        <div className="w-full min-w-0">
          <Field label={t('safe.clash.theirs', { version: clash.version })}>
            <Textarea
              readOnly
              dir="auto"
              rows={10}
              value={clash.theirs.text}
              className="font-mono"
            />
          </Field>
        </div>
      )}
      {plain(text, true) !== text && <p className="text-text-muted">{t('safe.note.odd')}</p>}
      <p role="status" className="text-body empty:hidden">
        {busy && t('safe.note.saving')}
        {!busy && saved !== undefined && t('safe.note.saved', { version: saved })}
      </p>
      {unsaved && !sent && <p className="text-body text-text-muted">{t('safe.note.unsaved')}</p>}
      <Why write error={error} />
      <Why error={unread} />
      <div className="flex min-w-0 flex-wrap gap-2">
        {!barred && !asks && (
          <Button
            variant="primary"
            disabled={!unsaved}
            loading={busy}
            labels={{ loading: t('safe.note.saving') }}
            onClick={() => save(base.version)}
          >
            {t('safe.note.save')}
          </Button>
        )}
        {asks && (
          <Button
            variant="primary"
            loading={busy}
            labels={{ loading: t('safe.note.saving') }}
            onClick={() => save(clash.version)}
          >
            {t('safe.clash.mine', { version: clash.version + 1 })}
          </Button>
        )}
        {clash?.is === 'both' && !busy && (
          <Button onClick={() => take(clash.version, clash.theirs)}>
            {t('safe.clash.take', { version: clash.version })}
          </Button>
        )}
        {asNew && !naming && (
          <Button onClick={() => setNaming(true)}>{t('safe.clash.asNew')}</Button>
        )}
        {clash?.is !== 'both' && (
          <Button onClick={() => ask(() => onStop(stale))}>
            {t(unsaved ? 'safe.note.drop' : 'safe.note.stop')}
          </Button>
        )}
      </div>
      {asNew && naming && (
        <NewNote
          space={file.space}
          body={() => ({ text: now.current, form })}
          onBusy={setMaking}
          onCancel={() => setNaming(false)}
          onMade={(made) => {
            release();
            onNew(made);
          }}
        />
      )}
      <Button aria-expanded={previews} onClick={() => setPreviews(!previews)}>
        {t('safe.note.preview')}
      </Button>
      {previews && <Preview text={text} />}
    </div>
  );
}

function Said({ clash }: { clash: Clash }) {
  const { t } = useTranslation();
  const gone = clash.is === 'gone';
  return (
    <section
      role="alert"
      className="flex w-full min-w-0 flex-col gap-1 rounded-card bg-warning-subtle p-4"
    >
      <h2 className="font-semibold">
        {gone ? t('safe.clash.gone') : t('safe.clash.title', { version: clash.version })}
      </h2>
      <p>{t(gone ? 'safe.clash.goneText' : `safe.clash.${clash.is}`)}</p>
    </section>
  );
}
