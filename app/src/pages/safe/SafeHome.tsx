// The home of the safe: how much there is, the ways to it, and a copy of everything.
import { Button } from '@iraven/odin-ui';
import { Archive, File, NotebookText, Trash2 } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigationType } from 'react-router';

import { Line, Lines } from '../account/Line';
import { DownloadOutcome, useDownload } from './Download';
import { readExport, readFiles, readNumbers } from './muninn';
import { bytes } from './names';
import { useSession } from '../../shell/session';
import { Sections } from './Sections';
import { readReached } from './views';
import { useRead, Why } from './why';

/** The notes that are counted at most. */
const mostCounted = 100;

export function SafeHome() {
  const { t, i18n } = useTranslation();
  const { auth, state } = useSession();
  const user = state.status === 'signed_in' ? state.user.id : '';
  const numbers = useRead('numbers', readNumbers);
  const notes = useRead('notes', (signal) =>
    readFiles({ kind: 'note', limit: mostCounted }, signal),
  );
  const views = useRead(`views ${user}`, (signal) => readReached(auth, user, signal));
  const own = views.value ?? [];
  const head = useRef<HTMLHeadingElement>(null);
  const arrived = useNavigationType();
  useEffect(() => {
    // The press that led here is on a page that is gone.
    if (arrived === 'PUSH') head.current?.focus();
  }, [arrived]);
  const { value: space } = numbers;
  const number = (n: number) => n.toLocaleString(i18n.language);
  const size = (n: number) => bytes(n, i18n.language);

  const way = (to: string, icon: ReactNode, name: string, count?: ReactNode) => (
    <Line
      icon={icon}
      title={
        <Link to={to} className="inline-flex min-h-control items-center underline">
          {t(`safe.home.${name}`)}
        </Link>
      }
      detail={t(`safe.home.${name}Text`)}
    >
      {count}
    </Line>
  );
  const counted = notes.value && {
    count: notes.value.files.length,
    n: `${number(notes.value.files.length)}${notes.value.after === undefined ? '' : '+'}`,
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <h1 ref={head} tabIndex={-1} className="font-display text-page font-bold">
        {t('nav.safe')}
      </h1>
      <Why
        error={numbers.error}
        onRetry={() => {
          numbers.reload();
          notes.reload();
        }}
      />
      {!numbers.error && <Why error={views.error} onRetry={views.reload} />}
      <Lines>
        {own.length > 0 && <Sections views={own} />}
        {views.value && own.length === 0 && (
          <>
            {way(
              '/safe/notes',
              <NotebookText />,
              'notes',
              counted && t('safe.home.notes', counted),
            )}
            {way(
              '/safe/files',
              <File />,
              'all',
              space && t('safe.home.files', { count: space.files, n: number(space.files) }),
            )}
          </>
        )}
        {way('/safe/trash', <Trash2 />, 'trash')}
      </Lines>
      {space && (
        <p className="text-body text-text-muted">
          {t('safe.home.used', { size: size(space.bytes), limit: size(space.limit_bytes) })}
        </p>
      )}
      <Everything />
    </div>
  );
}

function Everything() {
  const { t } = useTranslation();
  const { outcome, take } = useDownload();
  return (
    <Lines>
      <Line
        icon={<Archive />}
        title={t('safe.home.copy')}
        detail={t('safe.home.copyText')}
        below={outcome && <DownloadOutcome outcome={outcome} given={t('safe.home.copySaved')} />}
      >
        <Button
          aria-label={t('safe.home.copyDo')}
          loading={outcome?.is === 'busy'}
          onClick={() => void take('my-files.tar.gz', 'application/gzip', readExport)}
        >
          {t('safe.file.download')}
        </Button>
      </Line>
    </Lines>
  );
}
