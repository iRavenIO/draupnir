// The search of a section of notes or files, in its own folder only.
import { Button, Field, Input } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ApiError } from '../../api/client';
import { submit } from '../signin/shared';
import type { Section } from './Browse';
import { findByPath, readNumbers, search, within, type Found, type SpaceFile } from './muninn';
import { plain } from './names';
import { Press } from './Press';
import { asError, Why } from './why';

export function Search({
  section,
  onOpen,
}: {
  section: Section;
  onOpen: (file: SpaceFile) => void;
}) {
  const { t } = useTranslation();
  const { root = '', space, kind, subfolders } = section;
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<Found & { behind: boolean }>();
  const [failed, setFailed] = useState<ApiError>();
  const [gone, setGone] = useState(false);
  /** Which question is the newest; an answer to another one changes nothing. */
  const newest = useRef(0);

  const ask = async () => {
    const mine = ++newest.current;
    const q = typed.trim();
    setFailed(undefined);
    setGone(false);
    setFound(undefined);
    if (!q) return;
    try {
      const answer = await search({ space, q, prefix: root, kind });
      // A head that cannot be read leaves it open whether the newest changes are in.
      const head = await readNumbers(undefined, space).then(
        (numbers) => numbers.head,
        () => Infinity,
      );
      if (mine !== newest.current) return;
      const here = (path: string) => within(path, root, subfolders);
      const hits = answer.hits.filter((hit) => here(hit.path));
      const more = answer.more || hits.length < answer.hits.length;
      setFound({ ...answer, hits, more, behind: answer.commit < head });
    } catch (error) {
      if (mine === newest.current) setFailed(asError(error));
    }
  };

  /** A hit can be older than the file: what is there now is asked for before it is opened. */
  const open = async (hit: { file: string; path: string }) => {
    const mine = newest.current;
    setFailed(undefined);
    setGone(false);
    try {
      const file = await findByPath(space, hit.path, hit.file);
      if (mine !== newest.current) return;
      if (file) onOpen(file);
      else setGone(true);
    } catch (error) {
      if (mine === newest.current) setFailed(asError(error));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form
        role="search"
        className="flex min-w-0 flex-wrap items-end gap-2"
        onSubmit={submit(() => void ask())}
      >
        <Field label={t('safe.section.search')}>
          <Input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </Field>
        <Button type="submit">{t('safe.section.searchDo')}</Button>
      </form>
      <Why error={failed} />
      {gone && <p role="status">{t('safe.section.itemGone')}</p>}
      {found && !found.meaning && <p role="status">{t('safe.section.wordsOnly')}</p>}
      {found && !kind && <p role="status">{t('safe.section.textsOnly')}</p>}
      {found?.behind && <p role="status">{t('safe.section.behind')}</p>}
      {found?.more && <p role="status">{t('safe.section.moreHits')}</p>}
      {found && found.hits.length === 0 && <p role="status">{t('safe.section.noHit')}</p>}
      {found && found.hits.length > 0 && (
        <ul aria-label={t('safe.section.hits')} className="divide-y divide-border">
          {found.hits.map((hit) => (
            <li key={hit.file} className="flex min-w-0 flex-col gap-1 py-2">
              <bdi className="min-w-0">
                <Press onClick={() => void open(hit)}>{plain(hit.path.slice(root.length))}</Press>
              </bdi>
              <p dir="auto" className="line-clamp-2 text-small text-text-muted wrap-anywhere">
                {plain(hit.text)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
