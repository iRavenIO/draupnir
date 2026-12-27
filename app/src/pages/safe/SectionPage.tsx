// One section of the owner. What it shows is in the person's own space, unless it names another.
import { Skeleton } from '@iraven/odin-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { api } from '../../api/client';
import { isRecord } from '../../api/read';
import { useSession } from '../../shell/session';
import { NotFound } from '../Placeholder';
import { Browse } from './Browse';
import { MemorySection } from './MemorySection';
import { TableSection } from './TableSection';
import { readKept, readTemplate, said, type View } from './views';
import { useRead, Why } from './why';

export function SectionPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const { auth, state } = useSession();
  const user = state.status === 'signed_in' ? state.user.id : '';
  const views = useRead(`views ${user}`, (signal) => readKept(auth, user, signal));
  if (views.error) return <Why error={views.error} onRetry={views.reload} />;
  if (!views.value) return <Skeleton label={t('common.loading')} />;
  const view = views.value.find((one) => one.id === id);
  return view ? <Ready view={view} /> : <NotFound />;
}

/**
 * Whether the person's space has the template the section needs, and whether they may write in a
 * shared space. What cannot be read is a no.
 */
async function standing(view: View, signal: AbortSignal) {
  const ready = view.minTemplate <= 1 || (await readTemplate(signal)) >= view.minTemplate;
  let writes = true;
  if (view.source.space !== undefined) {
    const body = await api<unknown>('GET', '/muninn/v1/spaces', { signal });
    const spaces = isRecord(body) && Array.isArray(body['spaces']) ? body['spaces'] : [];
    writes = spaces.some(
      (one) => isRecord(one) && one['id'] === view.source.space && one['write'] === true,
    );
  }
  return { ready, write: view.canEdit && writes };
}

function Ready({ view }: { view: View }) {
  const { t, i18n } = useTranslation();
  const fallback = useSession().boot.portal.defaultLanguage;
  const at = useRead(view.id, (signal) => standing(view, signal));
  const title = said(view.title, i18n.language, fallback) || view.id;
  const about = said(view.description, i18n.language, fallback);
  const files = view.kind === 'notes' || view.kind === 'files';
  const usable = at.value?.ready;

  if (usable && files) return <Files view={view} write={at.value!.write} />;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Link to="/safe" className="inline-flex min-h-control items-center self-start underline">
        {t('nav.safe')}
      </Link>
      <h1 dir="auto" className="font-display text-page font-bold wrap-anywhere">
        {title}
      </h1>
      {about && <p className="text-text-muted wrap-anywhere">{about}</p>}
      <Why error={at.error} onRetry={at.reload} />
      {!at.value && !at.error && <Skeleton label={t('common.loading')} />}
      {at.value && !usable && <p role="status">{t('safe.section.notYet')}</p>}
      {usable && view.kind === 'memory' && <MemorySection view={view} write={at.value!.write} />}
      {usable && (view.kind === 'table' || view.kind === 'form') && (
        <TableSection view={view} write={at.value!.write} />
      )}
    </div>
  );
}

/** A section of notes or files. The file that the address names is found by `Browse`. */
function Files({ view, write }: { view: View; write: boolean }) {
  const { i18n } = useTranslation();
  const fallback = useSession().boot.portal.defaultLanguage;
  const title = said(view.title, i18n.language, fallback) || view.id;
  const about = said(view.description, i18n.language, fallback);
  const { folder, space } = view.source;
  const { subfolders, starter, types, maxMb } = view.config;
  return (
    <>
      {about && <p className="text-text-muted wrap-anywhere">{about}</p>}
      <Browse
        section={{
          title: 'nav.safe',
          heading: title,
          root: folder,
          trash: false,
          readOnly: !write,
          subfolders,
          starter,
          types,
          space,
          address: `/safe/${view.id}`,
          ...(maxMb !== undefined && { maxMb }),
          ...(view.kind === 'notes' && { kind: 'note' as const }),
        }}
      />
    </>
  );
}
