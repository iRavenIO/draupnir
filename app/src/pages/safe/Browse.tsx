// One place of the safe: its list and the file that is opened from it. Which folder, page and file is
// open is held here and nowhere else. The address and the history of the browser know only the number
// of a place, so no name of a file outlives the page. After a reload the section begins anew.
import { Button } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router';

import { isRecord } from '../../api/read';
import { FilePage } from './FilePage';
import { List } from './List';
import { findById, restore, within, type SpaceFile } from './muninn';
import { Search } from './Search';
import { useReturn } from './NameForm';
import { folderOf, plain, said, split } from './names';
import { NewNote } from './NewNote';
import { Press } from './Press';
import { Upload } from './Upload';
import { useRead, useWrite, Why } from './why';

export interface Section {
  title: string;
  /** The title as the owner wrote it, in place of the one of `title`. */
  heading?: string;
  /** The folder of a section of the owner, with its slash. Nothing above it is shown here. */
  root?: string;
  /** No control that writes is shown. */
  readOnly?: boolean;
  /** Without them only what lies in the folder itself is listed. */
  subfolders?: boolean;
  /** What a new note begins with. */
  starter?: string;
  types?: string[];
  maxMb?: number;
  kind?: 'note';
  trash: boolean;
  /** A shared space; nothing is the person's own. */
  space?: string | undefined;
  /** The address of a section of the owner, under which an open file has its own. */
  address?: string;
}

export interface Place {
  /** The open folder, with its slash; empty at the top. */
  folder: string;
  /** Where each page after the first one begins, as the server said. */
  after: string[];
  file?: SpaceFile;
  /** The file is a new note, to be written at once. */
  edit?: boolean;
  /** What was opened from this list; it has the focus again on the way back. */
  opened?: string;
}

interface Done {
  at: number;
  words: string;
  undo?: SpaceFile;
}

export function Browse({ section }: { section: Section }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const arrived = useNavigationType();
  const { pathname, state } = useLocation();
  const [visit] = useState(() => crypto.randomUUID());
  const root = section.root ?? '';
  const [places, setPlaces] = useState<Record<number, Place>>({
    0: { folder: root, after: [] },
  });
  const count = useRef(1);
  const [done, setDone] = useState<Done>();
  const [turn, setTurn] = useState(0);
  const head = useRef<HTMLHeadingElement>(null);
  // Only the notes and the trash are one list; everything else lies in folders.
  const folders = !section.kind && !section.trash && section.subfolders !== false;

  const { item } = useParams();
  // An entry of the history from before a reload, or an address that was opened, knows no place
  // here: what the address names is shown. Each file named so has a place below zero.
  const ours = isRecord(state) && state['visit'] === visit;
  const [outside, setOutside] = useState<string[]>([]);
  const named = !ours && section.address ? item : undefined;
  if (named && !outside.includes(named)) setOutside([...outside, named]);
  const asked: unknown = ours ? state['place'] : 0;
  let at = typeof asked === 'number' && places[asked] ? asked : 0;
  if (named) at = -1 - (outside.includes(named) ? outside.indexOf(named) : outside.length);
  const sought = named && !places[at] ? named : undefined;
  const place = places[at] ?? { folder: root, after: [] };
  const { folder, file } = place;

  const here = useRef(at);
  const first = useRef(true);
  useEffect(() => {
    here.current = at;
    setDone((now) => (now?.at === at ? now : undefined));
    // The page that was just loaded keeps the focus where the browser put it, and the list gives it
    // back to the row that was opened.
    if (!(first.current && arrived !== 'PUSH') && !(arrived === 'POP' && place.opened)) {
      head.current?.focus();
    }
    first.current = false;
    return () => void (here.current = Number.NaN);
  }, [at]);

  const change = (n: number, to: Partial<Place>) =>
    setPlaces((now) => ({ ...now, [n]: { ...now[n]!, ...to } }));
  /** What a file is now, in every place of the history that holds it. */
  const know = (now: SpaceFile) =>
    setPlaces((all) =>
      Object.fromEntries(
        Object.entries(all).map(([n, one]) => [
          n,
          one.file?.id === now.id ? { ...one, file: now } : one,
        ]),
      ),
    );
  const go = (to: Place, replace = false): number => {
    const n = count.current;
    count.current += 1;
    setPlaces((now) => ({ ...now, [n]: to }));
    const { address, subfolders } = section;
    // The id of a file says nothing of what is in it, so it may stand in the address.
    let path = address ?? pathname;
    // A file from outside the section, met by a link, has no address under it.
    if (address && to.file && within(to.file.path, root, subfolders)) {
      path = `${address}/${to.file.id}`;
    }
    void navigate(path, { state: { visit, place: n }, replace });
    return n;
  };
  const list = (to: string): Place => ({ folder: to, after: [] });
  const open = (to: SpaceFile) => {
    if (!file) change(at, { opened: to.id });
    go({ folder, after: [], file: to });
  };
  /** The file went out of this list. An answer that comes when the person is elsewhere moves nobody. */
  const gone = (words: string, undo?: SpaceFile) => {
    const stays = here.current !== at;
    const n = stays ? here.current : go(list(folders && file ? folderOf(file.path) : root), true);
    setTurn((now) => now + 1);
    setDone({ at: n, words, ...(undo && { undo }) });
  };

  const title = section.heading ?? t(section.title);
  let heading = folder !== root ? t('safe.list.in', { title, folder: said(folder) }) : title;
  if (file) heading = plain(file.path);
  // The folders above what is shown.
  const above: string[] = [];
  const inside = folders ? (file ? folderOf(file.path) : folder) : '';
  for (let to = split(inside, root).opens; to; to = split(inside, to).opens) above.push(to);
  if (!file) above.pop();

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {(file || folder !== root) && (
        <nav aria-label={t('safe.list.trail')} className="flex min-w-0 flex-wrap gap-x-3">
          <Press onClick={() => go(list(root))}>{title}</Press>
          {above.map((to) => (
            <bdi key={to} className="min-w-0">
              <Press
                aria-label={t('safe.list.folder', { name: plain(to) })}
                onClick={() => go(list(to))}
              >
                {plain(to.slice(to.lastIndexOf('/', to.length - 2) + 1))}
              </Press>
            </bdi>
          ))}
        </nav>
      )}
      <h1
        ref={head}
        tabIndex={-1}
        dir="auto"
        className="font-display text-page font-bold wrap-anywhere"
      >
        {heading}
      </h1>
      <p role="status" className="text-body empty:hidden">
        {done?.at === at && done.words}
      </p>
      {done?.at === at && done.undo && (
        <Undo
          key={`${done.undo.id} ${turn}`}
          file={done.undo}
          onBack={() => {
            setDone({ at: here.current, words: t('safe.done.restored') });
            setTurn((now) => now + 1);
            if (here.current === at) head.current?.focus();
          }}
        />
      )}
      {sought ? (
        <Sought
          key={sought}
          id={sought}
          section={section}
          onFound={(found) =>
            setPlaces((now) => ({ ...now, [at]: { folder: root, after: [], file: found } }))
          }
        />
      ) : file ? (
        <FilePage
          key={at}
          file={file}
          edit={place.edit ?? false}
          onEditing={() => change(at, { edit: false })}
          onChange={(now, words) => {
            know(now);
            if (!words || here.current !== at) return;
            setDone({ at, words });
            head.current?.focus();
          }}
          onGone={gone}
          onOpen={open}
          readOnly={section.readOnly ?? false}
        />
      ) : (
        <>
          {section.address && <Search section={section} onOpen={open} />}
          {!section.trash && !section.readOnly && (
            <Add
              key={`add ${at}`}
              folder={folder}
              notes={section.kind === 'note'}
              section={section}
              onNote={(made) => go({ folder, after: [], file: made, edit: true })}
              onUpload={() => {
                setTurn((now) => now + 1);
                if (!Number.isNaN(here.current)) {
                  setDone({ at: here.current, words: t('safe.done.uploaded') });
                }
              }}
            />
          )}
          <List
            section={section}
            place={place}
            folders={folders}
            turn={`${at} ${turn}`}
            back={arrived === 'POP' ? place.opened : undefined}
            onMissing={() => head.current?.focus()}
            onOpen={open}
            onFolder={(to) => {
              change(at, { opened: to });
              go(list(to));
            }}
            onPage={(after) => go({ folder, after })}
          />
        </>
      )}
    </div>
  );
}

/** The file that an address names, looked for and then shown; or why it is not shown. */
function Sought({
  id,
  section,
  onFound,
}: {
  id: string;
  section: Section;
  onFound: (file: SpaceFile) => void;
}) {
  const { t } = useTranslation();
  const { space, root = '', kind, subfolders, address = '' } = section;
  const read = useRead(id, async (signal) => {
    const sought = await findById({ space, prefix: root, kind, subfolders }, id, signal);
    if ('file' in sought) onFound(sought.file);
    return sought;
  });
  const not = read.value && 'not' in read.value ? read.value.not : undefined;
  return (
    <>
      <Link to={address} className="inline-flex min-h-control items-center self-start underline">
        <bdi>{section.heading}</bdi>
      </Link>
      {not && <p role="status">{t(`safe.section.${not}`)}</p>}
      <Why error={read.error} onRetry={read.reload} />
      {!not && !read.error && <p role="status">{t('common.loading')}</p>}
    </>
  );
}

function Undo({ file, onBack }: { file: SpaceFile; onBack: () => void }) {
  const { t } = useTranslation();
  const { busy, error, write } = useWrite();
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button
        loading={busy}
        labels={{ loading: t('common.loading') }}
        onClick={() =>
          void write(file.id, async (key) => {
            await restore(file, key);
            onBack();
          })
        }
      >
        {t('safe.done.undo')}
      </Button>
      <Why write error={error} />
    </div>
  );
}

/** What can be added to a list: a note, or a file from this device. */
function Add({
  folder,
  notes,
  onNote,
  onUpload,
  section,
}: {
  folder: string;
  notes: boolean;
  onNote: (file: SpaceFile) => void;
  onUpload: () => void;
  section: Section;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { ref, back } = useReturn();
  const close = () => {
    back();
    setOpen(false);
  };
  if (!open) {
    return (
      <Button ref={ref} variant="primary" className="self-start" onClick={() => setOpen(true)}>
        {t(notes ? 'safe.new.open' : 'safe.upload.open')}
      </Button>
    );
  }
  // The fixed places make a file where its name says; a section of the owner, in its own folder.
  const within = section.root === undefined ? '' : folder;
  const flat = section.subfolders === false;
  const { starter } = section;
  if (notes) {
    return (
      <NewNote
        folder={within}
        flat={flat}
        space={section.space}
        {...(starter && { body: () => ({ text: starter, form: { mark: '', end: '\n' } }) })}
        onCancel={close}
        onMade={onNote}
      />
    );
  }
  return (
    <Upload
      folder={folder}
      within={section.root}
      flat={flat}
      space={section.space}
      types={section.types}
      maxMb={section.maxMb}
      onCancel={close}
      onDone={() => {
        close();
        onUpload();
      }}
    />
  );
}
