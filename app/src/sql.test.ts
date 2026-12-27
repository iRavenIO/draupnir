// The statements of a section, run on a real SQLite.
import { describe, expect, test } from 'vitest';

import {
  countRows,
  deleteRow,
  insertRow,
  q,
  selectByKey,
  selectPage,
  selectRow,
  shapeOf,
  updateRow,
  type Statement,
  type Value,
} from './pages/safe/sql';
import type { Column } from './pages/safe/views';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

const TABLE = 'my "people"; drop';
const NAME = 'full "name"';
const NOTE = 'order';

const column = (name: string): Column => ({
  name,
  input: 'text',
  label: {},
  required: false,
  readOnly: false,
  inList: true,
  choices: [],
});

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function made() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ${quoted(TABLE)} (${quoted(NAME)} TEXT, ${quoted(NOTE)} TEXT)`);
  const tables = [{ name: TABLE, columns: [NAME, NOTE] }];
  const shape = shapeOf(tables, TABLE, [column(NAME), column(NOTE), column('gone')], undefined)!;
  const run = ({ sql, params }: Statement) =>
    db.prepare(sql).all(...(params as (string | number | null)[]));
  return { db, shape, run };
}

const at = (value: Value) => ({ id: [value], row: { [NAME]: value, [NOTE]: value } });

const builders = (shape: ReturnType<typeof made>['shape'], value: Value): Statement[] => [
  insertRow(shape, { [NAME]: value, [NOTE]: value }),
  selectPage(shape, {
    search: String(value),
    sort: { column: NAME, dir: 'desc' },
    offset: 0,
    size: 10,
  }),
  selectRow(shape, [value]),
  selectByKey(shape, value),
  updateRow(shape, at(value), { [NOTE]: value }),
  deleteRow(shape, at(value)),
  insertRow(shape, { [NAME]: value }, true),
  countRows(shape.table),
];

describe('sql', () => {
  test('Sql_EachBuilder_WithNamesThatNeedQuoting', () => {
    const { shape, run } = made();
    expect(shape.missing).toEqual(['gone']);
    run(insertRow(shape, { [NAME]: 'a', [NOTE]: '100%' }));
    run(insertRow(shape, { [NAME]: 'b', [NOTE]: '1000' }));
    run(insertRow(shape, {}));
    expect(run(countRows(shape.table))[0]).toMatchObject({ 'count(*)': 3 });
    const page = { search: '0%', sort: undefined, offset: 0, size: 10 };
    // A percent sign in a search is a percent sign.
    expect(run(selectPage(shape, page)).map((row) => row[NAME])).toEqual(['a']);
    const read = { id: [2], row: { [NAME]: 'b', [NOTE]: '1000' } };
    run(updateRow(shape, read, { [NOTE]: 'changed' }));
    expect(run(selectRow(shape, [2]))[0]).toMatchObject({ __id0: 2, [NOTE]: 'changed' });
    // What was read is no longer there: nothing is taken away.
    run(deleteRow(shape, read));
    expect(run(selectRow(shape, [2]))).toHaveLength(1);
    run(deleteRow(shape, { id: [2], row: { [NAME]: 'b', [NOTE]: 'changed' } }));
    expect(run(selectRow(shape, [2]))).toEqual([]);
  });

  test('a row is named by its number, also when two rows look the same', () => {
    const { shape, run } = made();
    run(insertRow(shape, { [NAME]: 'a' }));
    run(insertRow(shape, { [NAME]: 'a' }));
    run(deleteRow(shape, { id: [1], row: { [NAME]: 'a', [NOTE]: null } }));
    expect(run(countRows(shape.table))[0]).toMatchObject({ 'count(*)': 1 });
    run(insertRow(shape, { [NAME]: 'b' }, true));
    expect(run(countRows(shape.table))[0]).toMatchObject({ 'count(*)': 1 });
  });

  test('a table without a row number is named by its whole primary key', () => {
    const table = { name: 't', columns: ['a', 'b', 'c'], pk: ['a', 'b'] };
    const shape = shapeOf([table], 't', [column('c')], undefined, true)!;
    expect(shape.id).toEqual(['a', 'b']);
    expect(selectRow(shape, ['x', 'y']).sql).toContain('WHERE "a" IS ? AND "b" IS ?');
    expect(shapeOf([table], 't', [column('c')], 'rowid')?.key).toBe('rowid');
  });

  test('Sql_NoTypedValueOutsideParams', () => {
    const { shape, run } = made();
    const plain = builders(shape, 'plain').map((one) => one.sql);
    const signs = ['"', "'", '%', '_', ';', '\\', '-', '?', ' ', 'a', ')'];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let turn = 0; turn < 200; turn += 1) {
      const value = Array.from({ length: 1 + (next() % 12) }, () => signs[next() % signs.length]);
      const built = builders(shape, value.join(''));
      expect(built.map((one) => one.sql)).toEqual(plain);
      for (const one of built) run(one);
    }
    expect(run(countRows(shape.table))[0]).toBeDefined();
  });

  test('Sql_RefusesUnknownColumn', () => {
    const { shape } = made();
    expect(() => q(shape.table, 'gone')).toThrow();
    expect(() => q(shape.table, 'x" OR 1=1 --')).toThrow();
    expect(shapeOf([shape.table], TABLE, [column(NAME)], 'no key')).toBeUndefined();
    expect(shapeOf([shape.table], 'other', [column(NAME)], undefined)).toBeUndefined();
  });
});
