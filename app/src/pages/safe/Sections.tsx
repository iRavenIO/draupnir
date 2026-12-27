// The sections of the owner on the home of the safe: title, description and a count.
import {
  Book,
  Briefcase,
  Calendar,
  Car,
  FileText,
  Folder,
  Gift,
  GraduationCap,
  Heart,
  House,
  Image,
  Key,
  Lightbulb,
  Mail,
  MapPin,
  NotebookText,
  Phone,
  Pill,
  Plane,
  Star,
  Table,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { api } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { useSession } from '../../shell/session';
import { Line } from '../account/Line';
import { readFiles } from './muninn';
import { query, readSchema } from './rows';
import { countRows } from './sql';
import { said, type View } from './views';
import { useRead } from './why';

const icons = {
  notes: <NotebookText />,
  files: <Folder />,
  table: <Table />,
  form: <UserRound />,
  memory: <Lightbulb />,
};

/** The names of the icon set that the owner can give a section; another one shows that of its kind. */
const named: Record<string, ReactNode> = {
  folder: <Folder />,
  'notebook-text': <NotebookText />,
  table: <Table />,
  'user-round': <UserRound />,
  user: <UserRound />,
  users: <Users />,
  lightbulb: <Lightbulb />,
  heart: <Heart />,
  star: <Star />,
  calendar: <Calendar />,
  phone: <Phone />,
  mail: <Mail />,
  book: <Book />,
  briefcase: <Briefcase />,
  house: <House />,
  car: <Car />,
  plane: <Plane />,
  wallet: <Wallet />,
  'file-text': <FileText />,
  image: <Image />,
  key: <Key />,
  'map-pin': <MapPin />,
  gift: <Gift />,
  pill: <Pill />,
  'graduation-cap': <GraduationCap />,
};

const MOST = 100;
/** The pages that are read at most for one count. */
const TURNS = 10;

/** Counts on over the pages until there are `MOST`: a "+" says that there is more. */
async function counted(
  page: (after?: string) => Promise<{ n: number; after: string | undefined }>,
) {
  let n = 0;
  let after: string | undefined;
  let turn = 0;
  do {
    const next = await page(after);
    n += next.n;
    after = next.after;
    turn += 1;
  } while (after && n < MOST && turn < TURNS);
  if (n >= MOST && (after || n > MOST)) return `${MOST}+`;
  return after ? (n ? `${n}+` : '') : String(n);
}

/** Nothing where there is no count, and also where it could not be read. */
async function count(view: View, signal: AbortSignal): Promise<string> {
  const space = view.source.space ?? 'me';
  if (view.kind === 'notes' || view.kind === 'files') {
    const prefix = view.source.folder;
    const kind = view.kind === 'notes' ? 'note' : undefined;
    return counted(async (at) => {
      const { files, after } = await readFiles(
        { space: view.source.space, prefix, kind, limit: MOST, after: at },
        signal,
      );
      const here = view.config.subfolders
        ? files
        : files.filter((one) => !one.path.slice(prefix.length).includes('/'));
      return { n: here.length, after };
    });
  }
  if (view.kind === 'table') {
    const where = { space, file: view.source.file };
    const table = (await readSchema(where, signal)).find((one) => one.name === view.source.table);
    if (!table) return '';
    const { rows } = await query(where, countRows(table), signal);
    return typeof rows[0]?.[0] === 'number' ? String(rows[0][0]) : '';
  }
  if (view.kind === 'memory') {
    const path = `/muninn/v1/spaces/${encodeURIComponent(space)}/memory`;
    const { kinds } = view.config;
    const only = kinds.length === 1 ? kinds[0] : undefined;
    return counted(async (at) => {
      const query = { limit: MOST, after: at, kind: only };
      const body = await api<unknown>('GET', path, { query, signal });
      if (!isRecord(body) || !Array.isArray(body['items'])) throw new Error('No list.');
      const here = body['items'].filter(
        (one) => !kinds.length || (isRecord(one) && kinds.includes(textOf(one['kind']))),
      );
      return { n: here.length, after: textOf(body['next_after']) || undefined };
    });
  }
  return '';
}

function One({ view }: { view: View }) {
  const { i18n } = useTranslation();
  const fallback = useSession().boot.portal.defaultLanguage;
  const number = useRead(view.id, (signal) => count(view, signal));
  const title = said(view.title, i18n.language, fallback) || view.id;
  const about = said(view.description, i18n.language, fallback);
  return (
    <Line
      icon={named[view.icon] ?? icons[view.kind]}
      title={
        <Link to={`/safe/${view.id}`} className="underline">
          <bdi>{title}</bdi>
        </Link>
      }
      detail={
        <>
          {about && <bdi className="wrap-anywhere">{about}</bdi>}
          {about && number.value && ' · '}
          {number.value}
        </>
      }
    />
  );
}

export const Sections = ({ views }: { views: View[] }) =>
  views.map((view) => <One key={view.id} view={view} />);
