// A page of a list, at most 50 rows. The server lists by path and knows no folders, so a file in a
// deeper folder is a row too: its folder is a button before its name.
import { Button } from '@iraven/odin-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useWhen } from '../account/common';
import { Line, Lines } from '../account/Line';
import type { Place, Section } from './Browse';
import { readFiles, type SpaceFile } from './muninn';
import { bytes, plain, split } from './names';
import { Press } from './Press';
import { useRead, Why } from './why';

export interface ListProps {
  section: Section;
  place: Place;
  folders: boolean;
  /** Another one reads the list again. */
  turn: string;
  /** The row that gets the focus, because the person came back from it. */
  back: string | undefined;
  onMissing: () => void;
  onOpen: (file: SpaceFile) => void;
  onFolder: (path: string) => void;
  onPage: (after: string[]) => void;
}

export function List(props: ListProps) {
  const { section, place, folders, turn, back, onMissing, onOpen, onFolder, onPage } = props;
  const { t } = useTranslation();
  const { folder, after } = place;
  const { value, error, reload } = useRead(turn, (signal) =>
    readFiles(
      {
        space: section.space,
        prefix: folder,
        kind: section.kind,
        trash: section.trash,
        after: after.at(-1),
      },
      signal,
    ),
  );
  const rows = useRef<HTMLDivElement>(null);
  const loaded = value !== undefined;
  useEffect(() => {
    if (!loaded || back === undefined) return;
    const found = [...(rows.current?.querySelectorAll<HTMLElement>('[data-file]') ?? [])];
    const row = found.find((one) => one.dataset['file'] === back);
    if (row) row.focus();
    else onMissing();
  }, [loaded, turn]);

  const page = after.length + 1;
  const all = value?.files ?? [];
  const files =
    section.subfolders === false
      ? all.filter((one) => !one.path.slice(folder.length).includes('/'))
      : all;
  const next = value?.after;
  const nothing = value && page === 1 && files.length === 0 && next === undefined;
  let empty = section.kind ? 'noNotes' : 'noFiles';
  if (section.trash) empty = 'noTrash';

  return (
    <div ref={rows} className="flex min-w-0 flex-col gap-3">
      {!value && !error && <p role="status">{t('common.loading')}</p>}
      <Why error={error} onRetry={reload} />
      {nothing && <p>{t(`safe.list.${empty}`)}</p>}
      {files.length > 0 && (
        <FileRows
          section={section}
          files={files}
          open={folders ? folder : undefined}
          onOpen={onOpen}
          onFolder={onFolder}
        />
      )}
      <p role="status" className="text-body text-text-muted empty:hidden">
        {value &&
          (page > 1 || next !== undefined) &&
          t('safe.list.page', { page, n: files.length, count: files.length })}
      </p>
      {(page > 1 || next !== undefined) && (
        <nav aria-label={t('safe.list.pages')} className="flex flex-wrap gap-2">
          {page > 1 && (
            <Button onClick={() => onPage(after.slice(0, -1))}>{t('safe.list.before')}</Button>
          )}
          {next !== undefined && (
            <Button onClick={() => onPage([...after, next])}>{t('safe.list.next')}</Button>
          )}
        </nav>
      )}
    </div>
  );
}

export function FileRows({
  section,
  files,
  open,
  onOpen,
  onFolder,
}: {
  section: Section;
  files: SpaceFile[];
  /** The open folder; nothing where the whole path is shown. */
  open: string | undefined;
  onOpen: (file: SpaceFile) => void;
  onFolder: (path: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const when = useWhen();
  return (
    <Lines label={section.heading ?? t(section.title)}>
      {files.map((file) => (
        <Line
          key={file.id}
          title={<Name file={file} open={open} onOpen={onOpen} onFolder={onFolder} />}
          // A made-up file of a preview has no size and no date.
          detail={
            file.changed_at &&
            t(section.trash ? 'safe.list.deleted' : 'safe.list.changed', {
              size: bytes(file.size, i18n.language),
              at: when(section.trash ? file.deleted_at : file.changed_at),
            })
          }
        />
      ))}
    </Lines>
  );
}

/** Each part of a path stands in its own direction, and what cannot be seen is written out. */
function Name({
  file,
  open,
  onOpen,
  onFolder,
}: {
  file: SpaceFile;
  /** The open folder; nothing where the whole path is shown. */
  open: string | undefined;
  onOpen: (file: SpaceFile) => void;
  onFolder: (path: string) => void;
}) {
  const { t } = useTranslation();
  const { folder, between, name, opens } =
    open === undefined
      ? { folder: '', between: '', name: file.path, opens: '' }
      : split(file.path, open);
  return (
    <span className="flex min-w-0 flex-wrap items-center">
      {folder && (
        <bdi className="min-w-0">
          <Press
            data-file={opens}
            className="text-text-muted"
            aria-label={t('safe.list.folder', { name: plain(opens) })}
            onClick={() => onFolder(opens)}
          >
            {plain(folder)}
          </Press>
        </bdi>
      )}
      {between && <bdi className="min-w-0 wrap-anywhere text-text-muted">{plain(between)}</bdi>}
      <bdi className="min-w-0">
        <Press
          data-file={file.id}
          aria-label={t('safe.links.open', { name: plain(file.path) })}
          onClick={() => onOpen(file)}
        >
          {plain(name)}
        </Press>
      </bdi>
    </span>
  );
}
