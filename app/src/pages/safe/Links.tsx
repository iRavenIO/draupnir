// What a note points at and what points at it, each said as what it is. Nothing here leads out of
// the portal: a link to another place stands in the text only, written out.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Part } from '../account/common';
import { readIn, type Reference, type SpaceFile } from './muninn';
import { named, plain } from './names';
import { Press } from './Press';
import { useRead, Why } from './why';

const mostShown = 100;

/** One reference for each file; one that names no file stays as it is written. */
function once(refs: Reference[]): Reference[] {
  const seen = new Set<string>();
  return refs.filter((one) => {
    const key = one.file?.id ?? `${one.hidden} ${one.broken} ${one.name}`;
    return !seen.has(key) && seen.add(key);
  });
}

export interface LinksProps {
  file: SpaceFile;
  out: { refs: Reference[]; whole: boolean };
  onOpen: (file: SpaceFile) => void;
}

export function Links({ file, out, onOpen }: LinksProps) {
  const { t } = useTranslation();
  const into = useRead(`${file.id} in`, (signal) => readIn(file, undefined, signal));
  return (
    <>
      <References title={t('safe.links.out')} refs={out.refs} onOpen={onOpen}>
        {!out.whole && <p className="text-text-muted">{t('safe.links.unread')}</p>}
      </References>
      {into.value && (
        <References title={t('safe.links.in')} refs={into.value.refs} onOpen={onOpen}>
          {into.value.after !== undefined && (
            <p className="text-text-muted">{t('safe.links.moreIn')}</p>
          )}
        </References>
      )}
      {into.error && (
        <Part title={t('safe.links.in')}>
          <Why error={into.error} onRetry={into.reload} />
        </Part>
      )}
    </>
  );
}

function References({
  title,
  refs,
  onOpen,
  children,
}: {
  title: string;
  refs: Reference[];
  onOpen: (file: SpaceFile) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const all = once(refs);
  const shown = all.slice(0, mostShown);
  return (
    <Part title={title}>
      {all.length === 0 && <p className="text-text-muted">{t('safe.links.none')}</p>}
      {all.length > 0 && (
        <ul aria-label={title} className="flex w-full min-w-0 flex-col gap-1">
          {shown.map((one, n) => (
            <li key={n} className="flex min-w-0 flex-wrap items-center gap-x-3">
              <Target of={one} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
      {all.length > shown.length && (
        <p className="text-text-muted">
          {t('safe.links.more', { n: String(all.length - shown.length) })}
        </p>
      )}
      {children}
    </Part>
  );
}

function Target({ of, onOpen }: { of: Reference; onOpen: (file: SpaceFile) => void }) {
  const { t } = useTranslation();
  const { file } = of;
  if (of.hidden) return <span className="text-text-muted">{t('safe.links.hidden')}</span>;
  if (file && !of.broken && of.space === undefined) {
    return (
      <bdi className="min-w-0">
        <Press
          aria-label={t('safe.links.open', { name: plain(file.path) })}
          onClick={() => onOpen(file)}
        >
          {plain(file.path)}
        </Press>
      </bdi>
    );
  }
  let why = 'nothing';
  if (of.space !== undefined) why = 'elsewhere';
  else if (of.broken) why = file ? 'trash' : 'gone';
  const name = of.space !== undefined && file ? plain(file.path) : named(of.name);
  return (
    <>
      <bdi className="wrap-anywhere">{name}</bdi>
      <span className="text-text-muted">{t(`safe.links.${why}`)}</span>
    </>
  );
}
