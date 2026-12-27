// The routes of Muninn that the safe asks, as the pinned description says them (api/SOURCES). A path
// is one part of an address, its slashes encoded. A file of a shared space carries its space; one
// without is in the person's own (`me`).
import { api, ApiError } from '../../api/client';
import type { components } from '../../api/generated/muninn';

type Schemas = components['schemas'];
export type SpaceFile = Schemas['File'] & { space?: string | undefined };
export type Reference = Schemas['Reference'];
export type FileVersion = Schemas['VersionList']['versions'][number];
export type SpaceNumbers = Schemas['SpaceNumbers'];
type Written = Schemas['FileWritten'];

/** The rows of one page of a list. */
export const pageOf = 50;
/** The most of a text that is shown, and the longest note that is edited. */
export const mostText = 262_144;

const route = (space: string | undefined, ...parts: string[]) =>
  ['/muninn/v1/spaces', ...[space ?? 'me', ...parts].map((part) => encodeURIComponent(part))].join(
    '/',
  );

const inSpace = (file: Schemas['File'], space: string | undefined): SpaceFile =>
  space === undefined ? file : { ...file, space };

/** The references with the files of the same space marked as theirs. */
const refsIn = (refs: Reference[], space: string | undefined) =>
  refs.map((one) =>
    one.file && one.space === undefined ? { ...one, file: inSpace(one.file, space) } : one,
  );

const unreadable = () => new ApiError(200, 'internal', 'The answer could not be read.');
/** A list of an answer, when it is one. */
function listed<T>(list: T[] | undefined): T[] {
  if (!Array.isArray(list)) throw unreadable();
  return list;
}

export const readNumbers = (signal?: AbortSignal, space?: string) =>
  api<SpaceNumbers>('GET', route(space), { signal });

export interface Asked {
  space?: string | undefined;
  prefix?: string;
  kind?: 'note' | undefined;
  trash?: boolean;
  after?: string | undefined;
  limit?: number;
}

export async function readFiles(asked: Asked, signal?: AbortSignal) {
  const { space, prefix, kind, trash, after, limit = pageOf } = asked;
  const answer = await api<Schemas['FileList']>('GET', route(space, 'files'), {
    query: { prefix: prefix || undefined, kind, trash: trash ? 1 : undefined, after, limit },
    signal,
  });
  const files = listed(answer.files).map((file) => inSpace(file, space));
  return { files, after: answer.next_after ?? undefined };
}

/**
 * What the server says of a file now, or nothing when it is not at its path any more. There is no
 * route for the facts of one file, but its path is the first of those that begin with it.
 */
export async function readFile(file: SpaceFile): Promise<SpaceFile | undefined> {
  const trash = file.deleted_at !== null;
  const asked = { space: file.space, prefix: file.path, trash, limit: trash ? 200 : 1 };
  const { files } = await readFiles(asked);
  return files.find((one) => one.id === file.id);
}

export const readBytes = (
  file: { id: string; version: number; space?: string | undefined },
  signal?: AbortSignal,
  most?: number,
) =>
  api<Blob>('GET', route(file.space, 'files', file.id), {
    query: { version: file.version },
    blob: true,
    headers: most === undefined ? {} : { Range: `bytes=0-${most - 1}` },
    signal,
  });

export const readExport = (signal?: AbortSignal) =>
  api<Blob>('GET', route('me', 'export'), { blob: true, signal });

type Of = { id: string; space?: string | undefined };

export async function readVersions(file: Of, signal?: AbortSignal) {
  const from = route(file.space, 'files', file.id, 'versions');
  return listed((await api<Schemas['VersionList']>('GET', from, { signal })).versions);
}

export async function readOut(file: Of, signal?: AbortSignal) {
  const from = route(file.space, 'refs', file.id, 'out');
  const { refs, unread } = await api<Schemas['RefsOut']>('GET', from, { signal });
  return { refs: refsIn(listed(refs), file.space), whole: listed(unread).length === 0 };
}

export async function readIn(file: Of, after: string | undefined, signal?: AbortSignal) {
  const answer = await api<Schemas['RefsIn']>('GET', route(file.space, 'refs', file.id, 'in'), {
    query: { after, limit: pageOf },
    signal,
  });
  return { refs: refsIn(listed(answer.refs), file.space), after: answer.next_after ?? undefined };
}

/** What a write answers about its file. Without it, nobody here can say what became of the file. */
function fileOf(file: Schemas['File'] | null | undefined, space: string | undefined): SpaceFile {
  if (!file) throw unreadable();
  return inSpace(file, space);
}

/** Half a sign cannot be sent at all. Every other rule of a path is the server's. */
function whole(path: string) {
  if (/\p{Cs}/u.test(path)) throw new ApiError(400, 'path_invalid', '', '', { reason: 'not_utf8' });
}

/** Makes a file where none is. The base 0 says that nothing may be there. */
export async function make(
  path: string,
  body: Blob,
  key: string,
  signal?: AbortSignal,
  space?: string,
) {
  whole(path);
  const answer = await api<Written>('PUT', route(space, 'files', `path:${path}`), {
    raw: body,
    headers: { 'odin-base': '0' },
    idempotencyKey: key,
    signal,
  });
  return fileOf(answer.file, space);
}

/**
 * The next version of a file that is there. The file is named by its id: the route by a path would
 * write into another file, when one stands at that path since and has a version of the same number.
 */
export async function overwrite(
  file: { id: string; base: number; space?: string | undefined },
  body: Blob,
  key: string,
  signal?: AbortSignal,
) {
  const form = new FormData();
  const change = { op: 'put', file: file.id, base: file.base, part: 'body', size: body.size };
  form.append('changes', JSON.stringify([change]));
  form.append('body', body);
  const { files } = await api<Schemas['CommitResult']>('POST', route(file.space, 'commits'), {
    raw: form,
    idempotencyKey: key,
    signal,
  });
  return fileOf(listed(files)[0], file.space);
}

export const move = async (file: SpaceFile, path: string, key: string) => {
  whole(path);
  const options = { body: { path, base: file.version }, idempotencyKey: key };
  const moved = await api<Written>('POST', route(file.space, 'files', file.id, 'move'), options);
  return fileOf(moved.file, file.space);
};

export const remove = (file: SpaceFile, purge: boolean, key: string) =>
  api<Schemas['Committed']>('DELETE', route(file.space, 'files', file.id), {
    query: { purge: purge || undefined },
    headers: { 'odin-base': String(file.version) },
    idempotencyKey: key,
  });

/** Out of the trash, or with a version that one made the newest again. */
export const restore = async (file: SpaceFile, key: string, version?: number) => {
  const body = { base: file.version, ...(version !== undefined && { version }) };
  const options = { body, idempotencyKey: key };
  const from = route(file.space, 'files', file.id, 'restore');
  return fileOf((await api<Written>('POST', from, options)).file, file.space);
};

export interface Hit {
  file: string;
  path: string;
  text: string;
}

export interface Found {
  hits: Hit[];
  /** False when only the words were searched. */
  meaning: boolean;
  /** There may be hits that are not shown. */
  more: boolean;
  /** How far the index has come. */
  commit: number;
}

/** The best pieces of the space, one for each file. */
export async function search(asked: {
  space: string | undefined;
  q: string;
  prefix: string;
  kind: 'note' | undefined;
}): Promise<Found> {
  const { space, q, prefix, kind } = asked;
  const body = { q, k: 50, ...(prefix && { prefix }), ...(kind && { kinds: [kind] }) };
  const answer = await api<Schemas['SearchAnswer']>('POST', route(space, 'search'), { body });
  const hits = listed(answer.hits);
  const first = hits.filter((hit, at) => hits.findIndex((one) => one.file === hit.file) === at);
  // As many pieces as were asked for: there may be others.
  return { hits: first, meaning: answer.meaning, more: hits.length >= 50, commit: answer.commit };
}

/** The file of this id at the path, if it still stands there. */
export async function findByPath(space: string | undefined, path: string, id: string) {
  const { files } = await readFiles({ space, prefix: path, limit: 1 });
  return files.find((one) => one.id === id);
}

/** Whether a path lies in the folder of a section, as far as the section lists it. */
export const within = (path: string, folder: string, subfolders: boolean | undefined) =>
  path.startsWith(folder) && (subfolders !== false || !path.slice(folder.length).includes('/'));

/** The pages that are read at most to find a file, where no route answers it by the id alone. */
const TURNS = 25;

export type Sought =
  | { file: SpaceFile }
  /** It is not there, it is not the section's, or not all of the folder was read. */
  | { not: 'itemGone' | 'itemOutside' | 'itemUnsure' };

interface Within {
  space: string | undefined;
  prefix: string;
  kind: 'note' | undefined;
  subfolders: boolean | undefined;
}

/** The file of an address. A server without the route of the facts has its folder read instead. */
export async function findById(where: Within, id: string, signal?: AbortSignal): Promise<Sought> {
  const { space, prefix, kind, subfolders } = where;
  const here = (file: SpaceFile): Sought =>
    within(file.path, prefix, subfolders) && (!kind || file.kind === kind)
      ? { file }
      : { not: 'itemOutside' };
  try {
    const from = route(space, 'files', id, 'facts');
    const file = await api<Schemas['File']>('GET', from, { signal });
    if (file.id !== id) throw unreadable();
    return file.deleted_at === null ? here(inSpace(file, space)) : { not: 'itemGone' };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    if (error.code === 'file_not_found') return { not: 'itemGone' };
  }
  let after: string | undefined;
  for (let turn = 0; turn < TURNS; turn += 1) {
    const page = await readFiles({ space, prefix, kind, after, limit: 200 }, signal);
    const found = page.files.find((one) => one.id === id);
    if (found) return here(found);
    if (!page.after) return { not: 'itemGone' };
    after = page.after;
  }
  return { not: 'itemUnsure' };
}
