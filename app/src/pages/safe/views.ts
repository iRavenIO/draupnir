// The sections that the owner made, as Muninn answers them.
import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';

export const inputs = [
  'text',
  'long_text',
  'number',
  'money',
  'date',
  'time',
  'date_time',
  'yes_no',
  'choice',
  'many_choices',
  'email',
  'phone',
  'link',
  'file',
] as const;
export type InputKind = (typeof inputs)[number];

export type Words = Record<string, string>;

export interface Column {
  name: string;
  label: Words;
  input: InputKind;
  required: boolean;
  readOnly: boolean;
  inList: boolean;
  choices: { value: string; label: Words }[];
}

const kinds = ['notes', 'table', 'form', 'memory', 'files'] as const;

export interface View {
  id: string;
  icon: string;
  kind: (typeof kinds)[number];
  title: Words;
  description: Words;
  source: {
    space: string | undefined;
    folder: string;
    file: string;
    table: string;
    row: string | undefined;
  };
  config: {
    columns: Column[];
    key: string | undefined;
    sort: unknown;
    pageSize: number;
    subfolders: boolean;
    starter: string;
    types: string[];
    maxMb: number | undefined;
    kinds: string[];
    labels: Record<string, Words>;
    groupBy: 'kind' | 'month';
    canAdd: boolean;
  };
  canEdit: boolean;
  minTemplate: number;
}

const record = (value: unknown) => (isRecord(value) ? value : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? [...value] : []);
const strings = (value: unknown) => list(value).filter((one) => typeof one === 'string');

function words(value: unknown): Words {
  return Object.fromEntries(
    Object.entries(record(value)).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
}

/** The text in the page's language, else in the installation's, else in any. */
export function said(text: Words, language: string, fallback: string): string {
  return text[language] || text[fallback] || text['en'] || Object.values(text)[0] || '';
}

function column(value: unknown): Column[] {
  const one = record(value);
  const name = textOf(one['name']);
  const input = inputs.find((kind) => kind === one['input']);
  if (!name || !input) return [];
  return [
    {
      name,
      input,
      label: words(one['label']),
      required: one['required'] === true,
      readOnly: one['read_only'] === true,
      inList: one['in_list'] === true,
      choices: list(one['choices']).map((choice) => ({
        value: textOf(record(choice)['value']),
        label: words(record(choice)['label']),
      })),
    },
  ];
}

export function view(value: unknown): View[] {
  const one = record(value);
  const id = textOf(one['id']);
  const kind = kinds.find((each) => each === one['kind']);
  if (!/^viw_[A-Za-z0-9_-]+$/.test(id) || !kind) return [];
  const source = record(one['source']);
  const config = record(one['config']);
  const space = textOf(source['space']);
  const folder = textOf(source['folder']).replace(/^\/+|\/+$/g, '');
  const size = config['page_size'];
  return [
    {
      id,
      kind,
      icon: textOf(one['icon']),
      title: words(one['title']),
      description: words(one['description']),
      source: {
        space: space || undefined,
        folder: folder && `${folder}/`,
        file: textOf(source['file']),
        table: textOf(source['table']),
        row: textOf(record(source['row'])['key']) || undefined,
      },
      config: {
        columns: list(config['columns']).flatMap(column),
        key: textOf(config['key']) || undefined,
        sort: config['sort'],
        pageSize: typeof size === 'number' && size >= 1 && size <= 500 ? Math.floor(size) : 50,
        subfolders: config['subfolders'] === true,
        starter: textOf(config['starter']),
        types: strings(config['types']),
        maxMb: typeof config['max_mb'] === 'number' ? config['max_mb'] : undefined,
        kinds: strings(config['kinds']),
        labels: Object.fromEntries(
          Object.entries(record(config['labels'])).map(([key, label]) => [key, words(label)]),
        ),
        groupBy: config['group_by'] === 'month' ? 'month' : 'kind',
        canAdd: config['can_add'] === true,
      },
      // Only a plain true: a control that writes is never shown on a guess.
      canEdit: one['can_edit'] === true,
      minTemplate:
        typeof one['min_template_version'] === 'number' ? one['min_template_version'] : 1,
    },
  ];
}

/** The sections by position. A Muninn that knows none answers 404: then there are none. */
export async function readViews(signal?: AbortSignal): Promise<View[]> {
  try {
    const body = await api<unknown>('GET', '/muninn/v1/views', { signal });
    if (!isRecord(body) || !Array.isArray(body['views'])) {
      throw new ApiError(200, 'internal', 'The answer could not be read.');
    }
    return body['views'].flatMap(view);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return [];
    throw error;
  }
}

const kept = new WeakMap<object, { at: number; user: string; views: View[] }>();
const KEPT_MS = 60_000;

/** The list is kept for 60 seconds, for one person of one start of the page. A failure is not kept. */
export async function readKept(owner: object, user: string, signal?: AbortSignal) {
  const had = kept.get(owner);
  if (had && had.user === user && Date.now() - had.at < KEPT_MS) return had.views;
  const views = await readViews(signal);
  kept.set(owner, { at: Date.now(), user, views });
  return views;
}

/** The version of the template that the person's space has; 0 where it cannot be told. */
export async function readTemplate(signal?: AbortSignal): Promise<number> {
  const mine = await api<unknown>('GET', '/muninn/v1/spaces/me', { signal });
  const template = isRecord(mine) ? mine['template'] : undefined;
  const version = isRecord(template) ? template['version'] : undefined;
  return typeof version === 'number' ? version : 0;
}

/** The sections whose template the person's space has reached. What cannot be told is a no. */
export async function readReached(
  owner: object,
  user: string,
  signal: AbortSignal,
): Promise<View[]> {
  const views = await readKept(owner, user, signal);
  if (views.every((view) => view.minTemplate <= 1)) return views;
  const has = await readTemplate(signal).catch(() => 0);
  return views.filter((view) => view.minTemplate <= Math.max(has, 1));
}
