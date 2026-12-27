// The preview of a section, framed by the console's page "Safe": it is drawn with the parts of the
// safe from a message, with the rows the message gives. Nothing is asked and nothing is written.
import { Button } from '@iraven/odin-ui';
import type { i18n as I18n } from 'i18next';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isRecord, textOf } from '../../api/read';
import { loadLanguage, present } from '../../boot/language';
import type { Section } from './Browse';
import { FileRows } from './List';
import { MemoryItems } from './MemorySection';
import type { SpaceFile } from './muninn';
import { RowForm } from './RowForm';
import { shapeOf, type At, type Row } from './sql';
import { RowTable, useWords } from './TableSection';
import { said, view as viewOf, type View } from './views';

export const ready = 'odin:preview-ready';
const MOST = 100;

interface Told {
  view: View;
  rows: Row[];
  language: string;
  theme: 'light' | 'dark';
}

const isRow = (value: unknown): value is Row =>
  isRecord(value) &&
  Object.values(value).every(
    (one) => one === null || typeof one === 'string' || typeof one === 'number',
  );

/** Nothing for a message that does not have the whole form. */
function told(data: unknown): Told | undefined {
  if (!isRecord(data) || data['type'] !== 'odin:preview-section') return undefined;
  const { section, rows, language, theme } = data;
  if (!isRecord(section) || !isRecord(section['source']) || !isRecord(section['config'])) {
    return undefined;
  }
  const [view] = viewOf({ ...section, id: 'viw_preview' });
  const known = present.find((one) => one === language);
  if (!view || !known || (theme !== 'light' && theme !== 'dark')) return undefined;
  if (!Array.isArray(rows) || rows.length > MOST || !rows.every(isRow)) return undefined;
  return { view, rows, language: known, theme };
}

export function SectionPreview({ i18n }: { i18n: I18n }) {
  const [shown, setShown] = useState<Told>();
  useEffect(() => {
    // Only the window that holds or opened this one, and only of this origin. It is another
    // document with classes of its own: windows are compared by identity alone.
    const others = [window.parent, window.opener].filter(
      (one: Window | null): one is Window => Boolean(one) && one !== window,
    );
    let newest = 0;
    const heard = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin) return;
      if (!others.some((one) => one === event.source)) return;
      const next = told(event.data);
      if (!next) return;
      const mine = ++newest;
      void loadLanguage(i18n, next.language).then(() => {
        if (mine !== newest) return;
        document.documentElement.dataset['theme'] = next.theme;
        setShown(next);
      });
    };
    window.addEventListener('message', heard);
    for (const one of others) one.postMessage({ type: ready }, window.location.origin);
    return () => window.removeEventListener('message', heard);
  }, [i18n]);
  if (!shown) return null;
  return (
    <main className="flex min-w-0 flex-col gap-4 p-4">
      <Drawn key={JSON.stringify(shown.view)} view={shown.view} rows={shown.rows} />
    </main>
  );
}

function Drawn({ view, rows }: { view: View; rows: Row[] }) {
  const { i18n } = useTranslation();
  const title = said(view.title, i18n.language, 'en') || view.id;
  const about = said(view.description, i18n.language, 'en');
  return (
    <>
      <h1 dir="auto" className="font-display text-page font-bold wrap-anywhere">
        {title}
      </h1>
      {about && <p className="text-text-muted wrap-anywhere">{about}</p>}
      {(view.kind === 'notes' || view.kind === 'files') && <Files view={view} rows={rows} />}
      {view.kind === 'memory' && <Memory view={view} rows={rows} />}
      {(view.kind === 'table' || view.kind === 'form') && <Table view={view} rows={rows} />}
    </>
  );
}

function Files({ view, rows }: { view: View; rows: Row[] }) {
  const { t } = useTranslation();
  const section: Section = {
    title: 'nav.safe',
    heading: said(view.title, 'en', 'en') || view.id,
    trash: false,
    ...(view.kind === 'notes' && { kind: 'note' as const }),
  };
  const files = rows.map((row, at): SpaceFile => ({
    id: `fil_${at}`,
    path: textOf(row['path']),
    kind: view.kind === 'notes' ? 'note' : 'blob',
    media_type: '',
    version: 1,
    size: 0,
    sha256: '',
    changed_at: '',
    changed_by: '',
    deleted_at: null,
    tags: [],
  }));
  return (
    <>
      {view.canEdit && (
        <Button variant="primary" className="self-start">
          {t(view.kind === 'notes' ? 'safe.new.open' : 'safe.upload.open')}
        </Button>
      )}
      <FileRows
        section={section}
        files={files}
        open={view.source.folder}
        onOpen={() => {}}
        onFolder={() => {}}
      />
    </>
  );
}

function Memory({ view, rows }: { view: View; rows: Row[] }) {
  const { t, i18n } = useTranslation();
  const { labels, groupBy, canAdd } = view.config;
  const items = rows.map((row, at) => ({
    id: `mem_${at}`,
    at: textOf(row['at']),
    author: textOf(row['author']),
    kind: textOf(row['kind']),
    version: 1,
    text: textOf(row['text']),
  }));
  return (
    <>
      {view.canEdit && canAdd && (
        <Button variant="primary" className="self-start">
          {t('safe.section.add')}
        </Button>
      )}
      <MemoryItems
        items={items}
        groupBy={groupBy}
        word={(kind) => said(labels[kind] ?? {}, i18n.language, 'en') || kind}
        me=""
        actions={
          view.canEdit
            ? () => (
                <div className="flex flex-wrap gap-2">
                  <Button>{t('safe.section.forget')}</Button>
                </div>
              )
            : undefined
        }
      />
    </>
  );
}

function Table({ view, rows }: { view: View; rows: Row[] }) {
  const { t } = useTranslation();
  const words = useWords('en');
  const [open, setOpen] = useState<At>();
  const { table } = view.source;
  const { columns } = view.config;
  const shape = shapeOf(
    [{ name: table, columns: columns.map((one) => one.name) }],
    table,
    columns,
    undefined,
  );
  if (!shape) return null;
  const all = rows.map((row, at): At => ({ id: [at + 1], row }));
  const form = view.kind === 'form';
  const one = form ? (all[0] ?? { id: [], row: {} }) : open;
  if (one) {
    return (
      <>
        {!form && (
          <Button className="self-start" onClick={() => setOpen(undefined)}>
            {t('safe.section.back')}
          </Button>
        )}
        <RowForm
          preview
          where={{ space: 'me', file: view.source.file }}
          shape={shape}
          opened={{ ...one, version: 0 }}
          words={words}
          write={view.canEdit}
          files={false}
          folder={view.id}
          removable={!form}
          single={form}
          onSaved={() => {}}
        />
      </>
    );
  }
  return (
    <>
      {view.canEdit && (
        <Button variant="primary" className="self-start">
          {t('safe.section.add')}
        </Button>
      )}
      <RowTable shape={shape} rows={all} words={words} onOpen={setOpen} />
    </>
  );
}
