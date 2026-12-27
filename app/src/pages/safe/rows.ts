// The routes of a table file of one space, and a change that meets another one's.
import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import {
  countRows,
  same,
  selectRow,
  type At,
  type Shape,
  type Statement,
  type Table,
  type Value,
} from './sql';

const route = (space: string, what: string) =>
  `/muninn/v1/spaces/${encodeURIComponent(space)}/sql/${what}`;

const unreadable = () => new ApiError(200, 'internal', 'The answer could not be read.');

export interface Where {
  space: string;
  file: string;
}

export async function readSchema({ space, file }: Where, signal?: AbortSignal): Promise<Table[]> {
  const body = await api<unknown>('GET', route(space, 'schema'), { query: { file }, signal });
  if (!isRecord(body) || !Array.isArray(body['tables'])) throw unreadable();
  return body['tables'].filter(isRecord).map((one) => {
    const columns = (Array.isArray(one['columns']) ? one['columns'] : []).filter(isRecord);
    const at = (column: Record<string, unknown>) => Number(column['pk']) || 0;
    return {
      name: textOf(one['name']),
      columns: columns.map((column) => textOf(column['name'])),
      types: Object.fromEntries(
        columns.map((column) => [textOf(column['name']), textOf(column['type'])]),
      ),
      given: columns
        .filter((column) => column['notnull'] || (column['default'] ?? null) !== null)
        .map((column) => textOf(column['name'])),
      pk: columns
        .filter(at)
        .sort((a, b) => at(a) - at(b))
        .map((column) => textOf(column['name'])),
    };
  });
}

export interface Rows {
  version: number;
  rows: Value[][];
  columns: string[];
  /** The answer was cut: there are rows that are not here. */
  truncated: boolean;
}

const cell = (value: unknown): Value => {
  if (typeof value === 'string' || typeof value === 'number') return value;
  return isRecord(value) ? { $blob: textOf(value['$blob']) } : null;
};

export async function query(
  { space, file }: Where,
  { sql, params }: Statement,
  signal?: AbortSignal,
): Promise<Rows> {
  const body = await api<unknown>('POST', route(space, 'query'), {
    body: { file, sql, params },
    signal,
  });
  if (!isRecord(body) || typeof body['version'] !== 'number' || !Array.isArray(body['rows'])) {
    throw unreadable();
  }
  return {
    version: body['version'],
    rows: body['rows'].map((cells) => (Array.isArray(cells) ? cells.map(cell) : [])),
    columns: (Array.isArray(body['columns']) ? body['columns'] : []).map(textOf),
    truncated: body['truncated'] === true,
  };
}

/** The rows of a select of this shape: what names the row first, then the columns in order. */
export const found = (shape: Shape, { rows }: Rows): At[] =>
  rows.map((cells) => ({
    id: shape.id.map((_, n) => cells[n] ?? null),
    row: Object.fromEntries(
      shape.read.map((name, n) => [name, cells[shape.id.length + n] ?? null]),
    ),
  }));

export interface Written {
  version: number;
  /** The rows the statement wrote. */
  changed: number;
}

export async function exec(
  { space, file }: Where,
  base: number,
  statement: Statement,
  key: string,
): Promise<Written> {
  const body = await api<unknown>('POST', route(space, 'exec'), {
    body: { file, base, statements: [statement] },
    // Another base is another request.
    idempotencyKey: `${key}.${base}`,
  });
  if (!isRecord(body) || typeof body['version'] !== 'number') throw unreadable();
  if (typeof body['changed'] !== 'number') throw unreadable();
  return { version: body['version'], changed: body['changed'] };
}

const conflict = (error: unknown) => error instanceof ApiError && error.code === 'version_conflict';

export type Outcome =
  | { is: 'done' }
  /** Somebody else changed what was to be written. Nothing was written. */
  | { is: 'clash'; theirs: At; version: number }
  | { is: 'gone' };

/**
 * One change of one row. When it meets nothing, the row is read again: the change is sent once
 * more if everything that was read with the row is still the same, and else nothing is written.
 */
export async function change(
  where: Where,
  shape: Shape,
  at: At,
  base: number,
  build: (read: At) => Statement,
  key: string,
): Promise<Outcome> {
  let read = at;
  let version = base;
  for (let turn = 0; ; turn += 1) {
    try {
      if ((await exec(where, version, build(read), key)).changed === 1) return { is: 'done' };
    } catch (error) {
      if (!conflict(error)) throw error;
    }
    const now = await query(where, selectRow(shape, at.id));
    const [theirs] = found(shape, now);
    if (!theirs) return { is: 'gone' };
    if (turn > 0 || shape.read.some((name) => !same(theirs.row[name], at.row[name]))) {
      return { is: 'clash', theirs, version: now.version };
    }
    read = theirs;
    version = now.version;
  }
}

/**
 * A new row is sent again on the newest version. False when it was not written: there is a row
 * already where only the first one was meant.
 */
export async function add(
  where: Where,
  shape: Shape,
  base: number,
  statement: Statement,
  key: string,
  /** Told before it is sent on a newer version, so that a later press sends the same request. */
  onBase: (base: number) => void,
): Promise<boolean> {
  try {
    return (await exec(where, base, statement, key)).changed === 1;
  } catch (error) {
    if (!conflict(error)) throw error;
  }
  const { version } = await query(where, countRows(shape.table));
  onBase(version);
  return (await exec(where, version, statement, key)).changed === 1;
}
