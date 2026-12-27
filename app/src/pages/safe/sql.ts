// Every statement of a section is built here. A value goes into `params`, never into the text; a
// name of a table or a column is one that the schema gave, and it is quoted.
import type { Column } from './views';

export type Value = null | number | string | { $blob: string };
export type Row = Record<string, Value>;

export interface Statement {
  sql: string;
  params: Value[];
}

export interface Table {
  name: string;
  columns: string[];
  /** The declared type of each column. */
  types?: Record<string, string>;
  /** The columns of the primary key, in their order. */
  pk?: string[];
  /** The columns that SQLite fills itself or refuses to leave empty. */
  given?: string[];
}

export interface Shape {
  table: Table;
  /** The columns of the section that the table has, under the names of the table. */
  columns: Column[];
  /** Those of the section that it lacks. They are in no statement. */
  missing: string[];
  /** The column that the section names a row by: of `config.key`, else the hidden number. */
  key: string;
  /** What names exactly one row: the hidden number of the row, or the whole primary key. */
  id: string[];
  /** Columns that are part of that name. They are not changed in a row that is there. */
  fixed: string[];
  /** Everything that is read with a row, and has to be unchanged for a change of it. */
  read: string[];
  /** Key columns that a new row is given an id for, since nobody types them. */
  fill: string[];
  /** False where a new row would be left without its key. */
  insert: boolean;
}

/** The names SQLite gives the number of a row; a column of the same name hides one. */
const numbers = ['rowid', '_rowid_', 'oid'];

export const hiddenNumber = (table: Table) =>
  numbers.find((one) => !table.columns.some((column) => column.toLowerCase() === one));

export function q(table: Table, name: string): string {
  if (!numbers.includes(name) && !table.columns.includes(name)) {
    throw new Error('A name that the schema does not have.');
  }
  return `"${name.replaceAll('"', '""')}"`;
}

const from = (table: Table) => `"${table.name.replaceAll('"', '""')}"`;

/** SQLite takes names in any case. */
const found = (names: string[], name: string) =>
  names.find((one) => one === name) ??
  names.find((one) => one.toLowerCase() === name.toLowerCase());

/** Nothing when the table is not there, or the column that names a row is not. */
export function shapeOf(
  tables: Table[],
  name: string,
  columns: Column[],
  key: string | undefined,
  /** A table made WITHOUT ROWID. */
  numberless = false,
): Shape | undefined {
  const real = found(
    tables.map((one) => one.name),
    name,
  );
  const table = tables.find((one) => one.name === real);
  if (!table) return undefined;
  const pk = table.pk ?? [];
  const number = numberless ? undefined : hiddenNumber(table);
  const id = number ? [number] : pk;
  if (!id.length) return undefined;
  const named = key === undefined ? undefined : found(table.columns, key);
  if (key !== undefined && !named && key.toLowerCase() !== 'rowid') return undefined;
  const there: Column[] = [];
  const missing: string[] = [];
  for (const column of columns) {
    const own = found(table.columns, column.name);
    if (own) there.push({ ...column, name: own });
    else missing.push(column.name);
  }
  if (!there.length) return undefined;
  const fixed = [...pk, ...(named ? [named] : [])];
  const read = [...new Set([...there.map((one) => one.name), ...fixed])];
  const typed = there.filter((one) => !one.readOnly).map((one) => one.name);
  // The one INTEGER PRIMARY KEY of a table is the number of the row.
  const counted = number && pk.length === 1 && /^INTEGER$/i.test(table.types?.[pk[0]!] ?? '');
  const open = [...new Set(fixed)].filter(
    (name) => !typed.includes(name) && !table.given?.includes(name) && !(counted && name === pk[0]),
  );
  const fill = open.filter((name) => textual(table, name));
  const insert = fill.length === open.length;
  return { table, columns: there, missing, key: named ?? id[0]!, id, fixed, read, fill, insert };
}

/** A whole number beyond what JavaScript holds exactly, carried as text. */
export const isBig = (value: Value) =>
  typeof value === 'string' && /^-?\d{16,19}$/.test(value) && !Number.isSafeInteger(Number(value));

const textual = (table: Table, name: string) => /CHAR|CLOB|TEXT/i.test(table.types?.[name] ?? '');

/** The row has to be what was read. A column without a type keeps a large number as one. */
function is(table: Table, name: string, value: Value): Statement {
  const own = q(table, name);
  if (isBig(value) && !textual(table, name)) {
    return { sql: `(${own} IS ? OR ${own} IS CAST(? AS INTEGER))`, params: [value, value] };
  }
  return { sql: `${own} IS ?`, params: [value] };
}

const place = (table: Table, column: Column, value: Value) =>
  (column.input === 'number' || column.input === 'money') &&
  isBig(value) &&
  !textual(table, column.name)
    ? 'CAST(? AS INTEGER)'
    : '?';

export interface At {
  id: Value[];
  /** The values of the section's columns as they were read. */
  row: Row;
}

/** The row of this name, and only while it holds what was read. */
function unchanged({ table, id, read }: Shape, at: At): Statement {
  const parts = [
    ...id.map((name, n) => is(table, name, at.id[n] ?? null)),
    ...read.map((name) => is(table, name, at.row[name] ?? null)),
  ];
  return {
    sql: parts.map((one) => one.sql).join(' AND '),
    params: parts.flatMap((one) => one.params),
  };
}

const selected = ({ table, id, read }: Shape) =>
  [
    ...id.map((name, n) => `${q(table, name)} AS "__id${n}"`),
    ...read.map((name) => q(table, name)),
  ].join(', ');

const searched = new Set(['text', 'long_text', 'email', 'phone', 'link', 'choice', 'many_choices']);

export interface Page {
  search: string;
  sort: { column: string; dir: 'asc' | 'desc' } | undefined;
  offset: number;
  size: number;
}

const ordered = ({ table, id }: Shape) => id.map((name) => q(table, name)).join(', ');

/** One row more than a page is asked for, to know whether another page follows. */
export function selectPage(shape: Shape, { search, sort, offset, size }: Page): Statement {
  const { table, columns } = shape;
  const params: Value[] = [];
  let sql = `SELECT ${selected(shape)} FROM ${from(table)}`;
  const among = columns.filter((one) => one.inList && searched.has(one.input));
  if (search && among.length) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    sql += ` WHERE (${among.map((one) => `${q(table, one.name)} LIKE ? ESCAPE '\\'`).join(' OR ')})`;
    params.push(...among.map(() => like));
  }
  sql += ' ORDER BY ';
  if (sort) sql += `${q(table, sort.column)} ${sort.dir === 'desc' ? 'DESC' : 'ASC'}, `;
  sql += `${ordered(shape)} LIMIT ? OFFSET ?`;
  return { sql, params: [...params, size + 1, offset] };
}

export function selectRow(shape: Shape, id: Value[]): Statement {
  const parts = shape.id.map((name, n) => is(shape.table, name, id[n] ?? null));
  return {
    sql: `SELECT ${selected(shape)} FROM ${from(shape.table)} WHERE ${parts.map((one) => one.sql).join(' AND ')} LIMIT 1`,
    params: parts.flatMap((one) => one.params),
  };
}

export const selectByKey = (shape: Shape, value: Value): Statement => ({
  sql: `SELECT ${selected(shape)} FROM ${from(shape.table)} WHERE ${q(shape.table, shape.key)} IS ? ORDER BY ${ordered(shape)} LIMIT 1`,
  params: [value],
});

/** Fails on a table that has no number for its rows. */
export const numbered = ({ table, id }: Shape): Statement => ({
  sql: `SELECT ${q(table, id[0]!)} FROM ${from(table)} LIMIT 0`,
  params: [],
});

/** A row when two rows carry the same key, or two carry none. */
export const sameKey = ({ table, key }: Shape): Statement => ({
  sql: `SELECT 1 FROM ${from(table)} GROUP BY ${q(table, key)} HAVING count(*) > 1 LIMIT 1`,
  params: [],
});

export const countRows = (table: Table): Statement => ({
  sql: `SELECT count(*) FROM ${from(table)}`,
  params: [],
});

/** With `alone` the row is written only while the table has none. */
export function insertRow(shape: Shape, values: Row, alone = false): Statement {
  const { table, columns } = shape;
  let given = columns.filter((one) => values[one.name] !== undefined && values[one.name] !== null);
  const filled = shape.fill.filter((name) => values[name]);
  if (!given.length && !filled.length && !alone)
    return { sql: `INSERT INTO ${from(table)} DEFAULT VALUES`, params: [] };
  // DEFAULT VALUES takes no condition.
  if (!given.length && !filled.length) given = columns.slice(0, 1);
  const own = given.map((one) => values[one.name] ?? null);
  const params = [...own, ...filled.map((name) => values[name]!)];
  const names = [...given.map((one) => one.name), ...filled].map((one) => q(table, one)).join(', ');
  const places = [
    ...given.map((one, n) => place(table, one, own[n]!)),
    ...filled.map(() => '?'),
  ].join(', ');
  return {
    sql: alone
      ? `INSERT INTO ${from(table)} (${names}) SELECT ${places} WHERE NOT EXISTS (SELECT 1 FROM ${from(table)})`
      : `INSERT INTO ${from(table)} (${names}) VALUES (${places})`,
    params,
  };
}

export function updateRow(shape: Shape, at: At, changed: Row): Statement {
  const { table, columns } = shape;
  const given = columns.filter((one) => changed[one.name] !== undefined);
  const set = given
    .map((one) => `${q(table, one.name)} = ${place(table, one, changed[one.name]!)}`)
    .join(', ');
  const only = unchanged(shape, at);
  return {
    sql: `UPDATE ${from(table)} SET ${set} WHERE ${only.sql}`,
    params: [...given.map((one) => changed[one.name]!), ...only.params],
  };
}

export function deleteRow(shape: Shape, at: At): Statement {
  const only = unchanged(shape, at);
  return { sql: `DELETE FROM ${from(shape.table)} WHERE ${only.sql}`, params: only.params };
}

/** Two values of a cell are the same, also when both are the same bytes. */
export const same = (a: Value | undefined, b: Value | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
