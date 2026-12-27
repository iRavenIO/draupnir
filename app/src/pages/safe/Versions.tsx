// The versions of a file that the server still has, a page of them at a time.
import { Button } from '@iraven/odin-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Part, useWhen } from '../account/common';
import { Line, Lines } from '../account/Line';
import { Download } from './Download';
import { pageOf, readVersions, restore, type SpaceFile } from './muninn';
import { bytes } from './names';
import { useRead, useWrite, Why } from './why';

export interface VersionsProps {
  file: SpaceFile;
  /** An older version was made the newest; the file is what it is now. */
  onChange: (file: SpaceFile, words: string) => void;
  onStale: () => void;
  readOnly?: boolean;
}

export function Versions({ file, readOnly, onChange, onStale }: VersionsProps) {
  const { t, i18n } = useTranslation();
  const when = useWhen();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const { busy, error, write, clear } = useWrite();
  const read = useRead(open ? `${file.id} ${file.version}` : undefined, (signal) =>
    readVersions(file, signal),
  );
  // The newest first, whatever the order of the answer.
  const all = [...(read.value ?? [])].sort((a, b) => b.version - a.version);
  const shown = all.slice(page * pageOf, (page + 1) * pageOf);
  const more = (page + 1) * pageOf < all.length;

  return (
    <Part title={t('safe.versions.title')}>
      <Button
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setPage(0);
          clear();
        }}
      >
        {t(open ? 'safe.versions.hide' : 'safe.versions.show')}
      </Button>
      {open && !read.value && !read.error && <p role="status">{t('common.loading')}</p>}
      <Why error={read.error} onRetry={read.reload} />
      {shown.length > 0 && (
        <Lines label={t('safe.versions.title')}>
          {shown.map(({ version, size, at }) => {
            const newest = version === file.version;
            const facts = { size: bytes(size, i18n.language), at: when(at) };
            return (
              <Line
                key={version}
                title={t('safe.versions.one', { version })}
                detail={t(newest ? 'safe.versions.newest' : 'safe.versions.facts', facts)}
                below={
                  !newest &&
                  !readOnly &&
                  file.deleted_at === null && (
                    <Button
                      loading={busy}
                      labels={{ loading: t('common.loading') }}
                      onClick={() =>
                        void write(`${version} on ${file.version}`, async (key) => {
                          const now = await restore(file, key, version);
                          const words = { version, next: now.version };
                          onChange(now, t('safe.done.older', words));
                        })
                      }
                    >
                      {t('safe.versions.useOne', { version })}
                    </Button>
                  )
                }
              >
                <Download
                  file={{ id: file.id, path: file.path, space: file.space, version, size }}
                  label={t('safe.versions.download', { version })}
                />
              </Line>
            );
          })}
        </Lines>
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {page > 0 && <Button onClick={() => setPage(page - 1)}>{t('safe.list.before')}</Button>}
        {more && <Button onClick={() => setPage(page + 1)}>{t('safe.list.next')}</Button>}
      </div>
      <Why write error={error} />
      {error?.code === 'version_conflict' && (
        <Button onClick={onStale}>{t('safe.file.again')}</Button>
      )}
    </Part>
  );
}
