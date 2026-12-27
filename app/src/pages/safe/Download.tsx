// A download. The bytes come through the client of the API, because a link cannot send the token
// but in its address, and go to the browser as a file of a type that it does not open.
import { Button } from '@iraven/odin-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ApiError } from '../../api/client';
import { save } from '../account/common';
import { readBytes } from './muninn';
import { fileName } from './names';
import { asError, Why } from './why';

/** What a page can hold without harm: the bytes pass through the memory of the tab. */
const most = 536_870_912;

type Outcome = { is: 'busy' | 'given' | 'broken' } | { is: 'refused'; error: ApiError };

export function useDownload() {
  const [outcome, setOutcome] = useState<Outcome>();
  const ends = useRef<AbortController>(undefined);
  useEffect(() => () => ends.current?.abort(), []);
  /** `size` is what the server said of the file; without it the end of the answer has to do. */
  const take = async (
    name: string,
    type: string,
    work: (signal: AbortSignal) => Promise<Blob>,
    size?: number,
  ) => {
    if (outcome?.is === 'busy') return;
    const mine = new AbortController();
    ends.current = mine;
    setOutcome({ is: 'busy' });
    try {
      const bytes = await work(mine.signal);
      // Leaving the page ends the download, also while the last bytes come.
      if (mine.signal.aborted) return;
      if (size !== undefined && bytes.size !== size) return setOutcome({ is: 'broken' });
      save(name, bytes.slice(0, bytes.size, type));
      setOutcome({ is: 'given' });
    } catch (error) {
      if (mine.signal.aborted) return;
      const refused = asError(error);
      // The server began to answer, and the answer had no end.
      const broken = refused.status >= 200 && refused.status < 300;
      setOutcome(broken ? { is: 'broken' } : { is: 'refused', error: refused });
    }
  };
  return { outcome, take };
}

export function DownloadOutcome({
  outcome,
  given,
}: {
  outcome: Outcome | undefined;
  given: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <p role="status" className="text-body empty:hidden">
        {outcome?.is === 'given' && given}
      </p>
      {outcome?.is === 'broken' && (
        <p role="alert" className="text-danger">
          {t('safe.why.broken')}
        </p>
      )}
      <Why error={outcome?.is === 'refused' ? outcome.error : undefined} />
    </>
  );
}

export interface DownloadProps {
  file: { id: string; path: string; version: number; size: number; space?: string | undefined };
  /** The name of the button where its word alone does not say which file is meant. */
  label?: string;
}

export function Download({ file, label }: DownloadProps) {
  const { t } = useTranslation();
  const { outcome, take } = useDownload();
  if (file.size > most) return <p className="text-text-muted">{t('safe.file.tooLarge')}</p>;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button
        aria-label={label}
        loading={outcome?.is === 'busy'}
        onClick={() =>
          void take(
            fileName(file.path, file.id),
            'application/octet-stream',
            (signal) => readBytes(file, signal),
            file.size,
          )
        }
      >
        {t('safe.file.download')}
      </Button>
      <DownloadOutcome outcome={outcome} given={t('safe.file.given')} />
    </div>
  );
}
