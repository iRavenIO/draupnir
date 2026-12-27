// @vitest-environment jsdom
// The sections of the owner against a fake Muninn whose table file is a real SQLite.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { beforeEach, describe, expect, test, onTestFinished, vi } from 'vitest';

import { portal } from './mocks/app';
import { readKept } from './pages/safe/views';
import { at, keepSession } from './mocks/fake';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
type Db = InstanceType<typeof DatabaseSync>;

const app = portal();
const SPACE = '/muninn/v1/spaces/me';

let db: Db;
let version = 1;
let sent: { sql: string; params: unknown[] }[] = [];
/** Runs once before the next write: what somebody else does meanwhile. */
let meanwhile: (() => void) | undefined;
let broken = false;
/** The answers of a query are cut after this many rows. */
let cut: number | undefined;

const refusal = (status: number, code: string) =>
  HttpResponse.json({ error: { code, message: 'secret server words' } }, { status });

function view(kind: string, over: object = {}) {
  return {
    ...{ id: `viw_${kind}`, position: 1, title: { en: 'Contacts' }, kind, can_edit: true },
    ...{ description: { en: 'People you know' }, icon: 'folder', min_template_version: 1 },
    source: kind === 'memory' ? {} : { file: 'data/main.db', table: 'people' },
    config: {},
    ...over,
  };
}

const col = (name: string, input: string, over: object = {}) => ({
  ...{ name, input, label: { en: name }, in_list: true },
  ...over,
});

function sections(views: object[]) {
  app.server.use(http.get(at('/muninn/v1/views'), () => HttpResponse.json({ views })));
}

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE people (name TEXT, city TEXT, extra)`);
  db.exec(`INSERT INTO people VALUES ('Ada', 'Bern', NULL), ('Bo', 'Oslo', NULL)`);
  version = 1;
  sent = [];
  meanwhile = undefined;
  broken = false;
  cut = undefined;
  app.server.use(
    http.get(at(`${SPACE}/sql/schema`), () => {
      const columns = db.prepare(`SELECT name, type, pk FROM pragma_table_info('people')`).all();
      return HttpResponse.json({ tables: [{ name: 'people', columns }], user_version: 1 });
    }),
    http.post(at(`${SPACE}/sql/query`), async ({ request }) => {
      const { sql, params = [] } = (await request.json()) as { sql: string; params?: never[] };
      try {
        const statement = db.prepare(sql);
        statement.setReturnArrays(true);
        statement.setReadBigInts(true);
        // Large whole numbers are text, as Muninn writes them.
        const rows = (statement.all(...params) as unknown as unknown[][]).map((cells) =>
          cells.map((cell) => {
            if (typeof cell !== 'bigint') return cell;
            return Number.isSafeInteger(Number(cell)) ? Number(cell) : String(cell);
          }),
        );
        const some = cut === undefined ? rows : rows.slice(0, cut);
        const truncated = some.length < rows.length;
        return HttpResponse.json({ columns: [], rows: some, truncated, version });
      } catch {
        return refusal(400, 'sql_refused');
      }
    }),
    http.post(at(`${SPACE}/sql/exec`), async ({ request }) => {
      const body = (await request.json()) as {
        base: number;
        statements: { sql: string; params: never[] }[];
      };
      meanwhile?.();
      meanwhile = undefined;
      if (broken) return refusal(500, 'internal_error');
      if (body.base !== version) return refusal(409, 'version_conflict');
      let changed = 0;
      for (const one of body.statements) {
        sent.push(one);
        changed += Number(db.prepare(one.sql).run(...one.params).changes);
      }
      version += 1;
      return HttpResponse.json({ version, commit: version, changed });
    }),
  );
});

async function open(path: string) {
  keepSession();
  await app.open(path);
  await screen.findByRole('heading', { level: 1 });
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;
const click = async (user: User, name: string | RegExp) =>
  user.click(await screen.findByRole('button', { name }));
const type = async (label: string, value: string) =>
  void fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const people = () => db.prepare('SELECT name, city FROM people ORDER BY rowid').all();

const table = (columns = [col('name', 'text'), col('city', 'text')], over: object = {}) =>
  view('table', { config: { columns }, ...over });

/** Somebody else writes to the file. */
const other = (sql: string) => () => {
  db.exec(sql);
  version += 1;
};

describe('the home', () => {
  test('shows each section with its title, description and count', async () => {
    sections([table()]);
    await open('/safe');
    const link = await screen.findByRole('link', { name: 'Contacts' });
    await waitFor(() => expect(link.closest('li')!.textContent).toContain('People you know · 2'));
    expect(screen.queryByRole('link', { name: 'Notes' })).toBeNull();
  });

  test.each<[string, () => Response]>([
    ['there are none', () => HttpResponse.json({ views: [] })],
    ['Muninn knows none', () => refusal(404, 'not_found')],
  ])('keeps the three places when %s', async (_, answer) => {
    app.server.use(http.get(at('/muninn/v1/views'), answer));
    await open('/safe');
    await screen.findByRole('link', { name: 'Notes' });
    screen.getByRole('link', { name: 'Files' });
    screen.getByRole('link', { name: 'Trash' });
  });
});

describe('a table', () => {
  test('is searched, and a row is added, changed and deleted', async () => {
    sections([table()]);
    const user = await open('/safe/viw_table');
    await screen.findByRole('button', { name: 'Ada' });
    await type('Search', 'Osl');
    await click(user, 'Search');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ada' })).toBeNull());
    await click(user, 'Add');
    await type('name', `O'Neil; "x" 100%`);
    await click(user, 'Save');
    await waitFor(() => expect(people()).toHaveLength(3));
    await type('Search', '');
    await click(user, 'Search');
    await click(user, 'Ada');
    await type('city', 'Rome');
    await click(user, 'Save');
    await waitFor(() => expect(people()[0]).toMatchObject({ city: 'Rome' }));
    expect(sent.at(-1)!.sql).toBe(
      'UPDATE "people" SET "city" = ? WHERE "rowid" IS ? AND "name" IS ? AND "city" IS ?',
    );
    await click(user, 'Ada');
    await click(user, 'Delete');
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(people()).toHaveLength(2));
  });

  test('Table_Conflict_OtherRow_Resends', async () => {
    sections([table()]);
    const user = await open('/safe/viw_table');
    await click(user, 'Ada');
    await type('city', 'Rome');
    meanwhile = other(`UPDATE people SET city = 'Kiel' WHERE name = 'Bo'`);
    await click(user, 'Save');
    await waitFor(() =>
      expect(people()).toMatchObject([{ city: 'Rome' }, { city: 'Kiel' }] as object[]),
    );
    expect(sent).toHaveLength(1);
  });

  test('Table_Conflict_SameField_AsksUser', async () => {
    sections([table()]);
    const user = await open('/safe/viw_table');
    await click(user, 'Ada');
    await type('city', 'Rome');
    meanwhile = other(`UPDATE people SET city = 'Kiel' WHERE name = 'Ada'`);
    await click(user, 'Save');
    await screen.findByText(/Somebody else changed this meanwhile/);
    expect(people()[0]).toMatchObject({ city: 'Kiel' });
    expect((screen.getByLabelText('city', { selector: 'input' }) as HTMLInputElement).value).toBe(
      'Rome',
    );
    const go = screen.getByRole('button', { name: 'Continue with this choice' });
    expect(go.hasAttribute('disabled')).toBe(true);
    await user.click(screen.getByText('Keep mine'));
    await user.click(go);
    await click(user, 'Save');
    await waitFor(() => expect(people()[0]).toMatchObject({ city: 'Rome' }));
  });

  test('a new row whose answer was lost is made once', async () => {
    sections([table()]);
    const bases: number[] = [];
    const keys = new Map<string, number>();
    let turn = 0;
    app.server.use(
      http.post(at(`${SPACE}/sql/exec`), async ({ request }) => {
        const { base } = (await request.json()) as { base: number };
        const key = request.headers.get('idempotency-key')!;
        bases.push(base);
        if (keys.has(key)) return HttpResponse.json({ version: keys.get(key), changed: 1 });
        turn += 1;
        if (turn === 1) version += 1;
        if (base !== version) return refusal(409, 'version_conflict');
        // It is written, and the answer is lost.
        version += 1;
        keys.set(key, version);
        return refusal(500, 'internal_error');
      }),
    );
    const user = await open('/safe/viw_table');
    await click(user, 'Add');
    await type('name', 'Cy');
    await click(user, 'Save');
    await screen.findByRole('alert');
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(bases).toEqual([1, 2, 2]);
    expect(keys.size).toBe(1);
  });

  test('a save without an answer keeps what was typed, and leaving asks', async () => {
    sections([table()]);
    const user = await open('/safe/viw_table');
    await click(user, 'Ada');
    await type('city', 'Rome');
    broken = true;
    await click(user, 'Save');
    await screen.findByRole('alert');
    expect((screen.getByLabelText('city', { selector: 'input' }) as HTMLInputElement).value).toBe(
      'Rome',
    );
    expect(document.body.textContent).not.toContain('secret server words');
    await click(user, 'Back to the list');
    await screen.findByRole('dialog', { name: 'Leave this page?' });
  });

  test('MissingColumn_LeftOutAndSaid', async () => {
    sections([table([col('name', 'text'), col('gone', 'text')])]);
    const user = await open('/safe/viw_table');
    await screen.findByText('Some fields are not available.');
    await click(user, 'Ada');
    expect(screen.queryByLabelText('gone')).toBeNull();
  });

  test('a table that is not there is not available yet', async () => {
    sections([table(undefined, { source: { file: 'data/main.db', table: 'no' } })]);
    await open('/safe/viw_table');
    await screen.findByText('Not available yet.');
  });

  test('can_edit false shows no control that writes', async () => {
    sections([table(undefined, { can_edit: false })]);
    const user = await open('/safe/viw_table');
    await click(user, 'Ada');
    expect(screen.queryByRole('button', { name: /^(Save|Delete)$/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  test('Narrow_Cards', async () => {
    sections([table()]);
    await open('/safe/viw_table');
    const cell = (await screen.findByText('Oslo')).closest('td')!;
    expect(cell.className).toContain('max-md:block');
    expect(within(cell).getByText('city').className).toContain('md:hidden');
  });
});

test('Form_FirstRow_InsertsWhenNone', async () => {
  db.exec('DELETE FROM people');
  sections([
    view('form', {
      source: { file: 'data/main.db', table: 'people', row: 'first' },
      config: { columns: [col('name', 'text', { required: true }), col('city', 'text')] },
    }),
  ]);
  const user = await open('/safe/viw_form');
  await click(user, 'Save');
  await screen.findByText('Fill in this field.');
  expect(people()).toEqual([]);
  await type('name', 'Ada');
  await click(user, 'Save');
  await waitFor(() => expect(people()).toMatchObject([{ name: 'Ada' }]));
  await type('city', 'Bern');
  await click(user, 'Save');
  await waitFor(() => expect(people()).toMatchObject([{ name: 'Ada', city: 'Bern' }]));
});

const choices = ['red', 'blue'].map((value) => ({ value, label: { en: `the ${value}` } }));
const fill = (value: string) => async () => type('extra', value);

/** For each input: what is stored, what the page shows, what is done, what is stored then. */
const INPUTS: [string, unknown, string, (user: User) => Promise<unknown>, unknown][] = [
  ['text', 'one', 'one', fill('two'), 'two'],
  ['long_text', 'one', 'one', fill('a\nb'), 'a\nb'],
  ['number', 3, '3', fill('4.5'), 4.5],
  ['money', 1234, '12.34', fill('0.29'), 29],
  ['date', '2026-12-24', '2026-12-24', fill('2027-01-02'), '2027-01-02'],
  ['time', '10:30', '10:30', fill('11:45'), '11:45'],
  [
    'date_time',
    '2026-12-24T10:30:00Z',
    '24',
    fill('2027-01-02T08:00'),
    new Date('2027-01-02T08:00').toISOString().replace('.000Z', 'Z'),
  ],
  ['yes_no', 0, 'No', async (user) => user.click(screen.getByRole('switch')), 1],
  [
    'choice',
    'red',
    'the red',
    async (user) => {
      await user.click(screen.getByRole('combobox', { name: 'extra' }));
      await user.click(await screen.findByRole('option', { name: 'the blue' }));
    },
    'blue',
  ],
  [
    'many_choices',
    '["red"]',
    'the red',
    async (user) => {
      await user.click(screen.getByRole('button', { name: /^extra / }));
      await user.click(await screen.findByRole('option', { name: 'the blue' }));
      await user.keyboard('{Escape}');
    },
    '["red","blue"]',
  ],
  ['email', 'a@b.ch', 'a@b.ch', fill('c@d.ch'), 'c@d.ch'],
  ['phone', '+41 1', '+41 1', fill('+41 2'), '+41 2'],
  ['link', 'https://a.ch', 'https://a.ch', fill('https://b.ch'), 'https://b.ch'],
  [
    'file',
    'fil_1',
    'A file is kept here',
    async (user) => user.click(screen.getByRole('button', { name: 'Take the file out' })),
    null,
  ],
];

test.each(INPUTS)('Input_%s_ShowsAndSaves', async (input, stored, shown, act, saved) => {
  db.prepare('UPDATE people SET extra = ?').run(stored as string);
  sections([table([col('name', 'text'), col('extra', input, { choices })])]);
  const user = await open('/safe/viw_table');
  const row = (await screen.findByRole('button', { name: 'Ada' })).closest('tr')!;
  expect(row.textContent).toContain(shown);
  await click(user, 'Ada');
  await screen.findByRole('button', { name: 'Save' });
  await act(user);
  await click(user, 'Save');
  await waitFor(() => expect(sent).toHaveLength(1));
  const now = db.prepare(`SELECT extra FROM people WHERE name = 'Ada'`).get();
  expect(now!['extra']).toBe(saved);
  // Only what was touched is written.
  expect(sent[0]!.sql).toMatch(/^UPDATE "people" SET "extra" = \? WHERE "rowid" IS \? AND /);
});

describe('memory', () => {
  let items: Record<string, unknown>[];
  let asked: string[];
  const item = (id: string, kind: string, author: string, when = '2026-12-01T10:00:00Z') => ({
    ...{ id, kind, author, at: when, subject: null, tags: [], source: null, expires: null },
    ...{ version: 1, text: `text of ${id}` },
  });

  beforeEach(() => {
    items = [
      item('mem_1', 'fact', 'usr_1'),
      item('mem_2', 'preference', 'key_7', '2026-11-01T10:00:00Z'),
      item('mem_3', 'fact', 'key_7'),
    ];
    asked = [];
    const one = (id: unknown) => items.find((each) => each['id'] === id);
    app.server.use(
      http.get(at(`${SPACE}/memory`), () =>
        HttpResponse.json({
          items: items.map((each) => ({ ...each, text: undefined })),
          next_after: null,
        }),
      ),
      http.get(at(`${SPACE}/memory/:id`), ({ params }) =>
        one(params['id']) ? HttpResponse.json(one(params['id'])) : refusal(404, 'not_found'),
      ),
      http.delete(at(`${SPACE}/memory/:id`), ({ params }) => {
        asked.push(String(params['id']));
        if (broken) return refusal(503, 'store_unavailable');
        items = items.filter((each) => each['id'] !== params['id']);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(at(`${SPACE}/memory`), async ({ request }) => {
        const { text, kind } = (await request.json()) as { text: string; kind: string };
        items.push({ ...item('mem_9', kind, 'usr_1'), text });
        return HttpResponse.json(items.at(-1), { status: 201 });
      }),
    );
  });

  const memory = (config: object = {}, over: object = {}) =>
    sections([view('memory', { config, ...over })]);
  const dialog = async () => within(await screen.findByRole('dialog'));

  test('Memory_Grouping', async () => {
    memory({ labels: { fact: { en: 'Facts' } } });
    await open('/safe/viw_memory');
    const facts = (await screen.findByRole('heading', { name: 'Facts' })).closest('section')!;
    expect(within(facts).getAllByRole('listitem')).toHaveLength(2);
    screen.getByRole('heading', { name: 'preference' });
  });

  test('Memory_Grouping by month, the kinds that are shown only', async () => {
    memory({ group_by: 'month', kinds: ['preference'] });
    await open('/safe/viw_memory');
    await screen.findByRole('heading', { name: 'November 2026' });
    expect(screen.queryByText('text of mem_1')).toBeNull();
  });

  test('Author_Words', async () => {
    memory();
    await open('/safe/viw_memory');
    const own = (await screen.findByText('text of mem_1')).closest('li')!;
    expect(own.textContent).toContain('written by you');
    expect(screen.getByText('text of mem_2').closest('li')!.textContent).toContain(
      'written by an assistant',
    );
  });

  test('Cancel asks before a written memory is thrown away', async () => {
    memory({ can_add: true });
    const user = await open('/safe/viw_memory');
    await click(user, 'Add');
    const box = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Text' });
    await user.type(box, 'half a memory');
    await click(user, 'Cancel');
    const asked = await screen.findByRole('dialog');
    await user.click(within(asked).getByRole('button', { name: 'Stay' }));
    expect(box.value).toBe('half a memory');
  });

  test('Forget_DeletesAndRemoves', async () => {
    memory();
    const user = await open('/safe/viw_memory');
    const row = (await screen.findByText('text of mem_1')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Forget' }));
    expect(asked).toEqual([]);
    await user.click((await dialog()).getByRole('button', { name: 'Forget' }));
    await screen.findByText('It is forgotten.');
    expect(document.body.textContent).not.toContain('text of mem_1');
    expect(asked).toEqual(['mem_1']);
  });

  test('forgetting the item that is being changed leaves nothing of it', async () => {
    memory({ can_add: true });
    const user = await open('/safe/viw_memory');
    const row = (await screen.findByText('text of mem_1')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Change' }));
    await user.click(within(row).getByRole('button', { name: 'Forget' }));
    await user.click((await dialog()).getByRole('button', { name: 'Forget' }));
    await screen.findByText('It is forgotten.');
    expect(screen.queryByLabelText('Text')).toBeNull();
    expect(document.body.textContent).not.toContain('text of mem_1');
  });

  test('a forget that fails keeps the item and says so', async () => {
    memory();
    const user = await open('/safe/viw_memory');
    const row = (await screen.findByText('text of mem_1')).closest('li')!;
    broken = true;
    await user.click(within(row).getByRole('button', { name: 'Forget' }));
    await user.click((await dialog()).getByRole('button', { name: 'Forget' }));
    await screen.findByRole('alert');
    screen.getByText('text of mem_1');
    expect(screen.queryByText('It is forgotten.')).toBeNull();
  });

  test('ForgetAll_AsksTwice', async () => {
    memory();
    const user = await open('/safe/viw_memory');
    await click(user, 'Forget all');
    let box = await dialog();
    await user.type(box.getByRole('textbox'), 'forget');
    await user.click(box.getByRole('button', { name: 'Go on' }));
    await screen.findByText('Really forget everything?');
    expect(asked).toEqual([]);
    box = await dialog();
    await user.click(box.getByRole('button', { name: 'Yes, forget everything' }));
    await screen.findByText('3 items are forgotten.');
    await screen.findByText('Nothing is remembered here.');
    expect(asked).toEqual(['mem_1', 'mem_2', 'mem_3']);
  });

  test('R5: what is typed while a memory is saved stays, and the next save changes it', async () => {
    let answer = () => {};
    const changes: unknown[] = [];
    memory({ can_add: true });
    app.server.use(
      http.post(at(`${SPACE}/memory`), async ({ request }) => {
        const { text } = (await request.json()) as { text: string };
        await new Promise<void>((done) => (answer = done));
        items.push({ ...item('mem_9', 'fact', 'usr_1'), text });
        return HttpResponse.json(items.at(-1), { status: 201 });
      }),
      http.patch(at(`${SPACE}/memory/:id`), async ({ request, params }) => {
        changes.push([params['id'], await request.json()]);
        return HttpResponse.json(items.at(-1));
      }),
    );
    const user = await open('/safe/viw_memory');
    await click(user, 'Add');
    await type('Text', 'likes tea');
    await click(user, 'Save');
    await type('Text', 'likes tea with milk');
    await waitFor(() => {
      answer();
      screen.getByText('Saved.');
    });
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe(
      'likes tea with milk',
    );
    await click(user, 'Save');
    await waitFor(() =>
      expect(changes).toMatchObject([['mem_9', { text: 'likes tea with milk' }]]),
    );
  });

  /** Two pages: what is shown is only on the second one. */
  const paged = () => {
    const asked: (string | null)[] = [];
    app.server.use(
      http.get(at(`${SPACE}/memory`), ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query.get('kind'));
        const items = query.get('after') ? [item('mem_1', 'fact', 'usr_1')] : [];
        return HttpResponse.json({ items, next_after: query.get('after') ? null : 'mem_5' });
      }),
    );
    return asked;
  };

  test('a page with other kinds only is not the end', async () => {
    memory({ kinds: ['fact'] });
    const asked = paged();
    await open('/safe/viw_memory');
    await screen.findByText('text of mem_1');
    expect(asked[0]).toBe('fact');
    screen.getByRole('button', { name: 'Forget all' });
    expect(screen.queryByText('Nothing is remembered here.')).toBeNull();
  });

  test('a change that meets another one shows both and can be saved', async () => {
    const bases: unknown[] = [];
    memory({ can_add: true });
    app.server.use(
      http.patch(at(`${SPACE}/memory/:id`), async ({ request }) => {
        const { base } = (await request.json()) as { base: number };
        bases.push(base);
        if (base === 2) return HttpResponse.json(items[0]);
        items[0] = { ...items[0]!, version: 2, text: 'their words' };
        return refusal(409, 'version_conflict');
      }),
    );
    const user = await open('/safe/viw_memory');
    const row = (await screen.findByText('text of mem_1')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Change' }));
    await type('Text', 'my words');
    await click(user, 'Save');
    expect((await screen.findByRole('alert')).textContent).toContain('their words');
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('my words');
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(bases).toEqual([1, 2]);
  });

  test('forgetting all keeps a new item that is being typed', async () => {
    memory({ can_add: true });
    const user = await open('/safe/viw_memory');
    await click(user, 'Add');
    await type('Text', 'not saved yet');
    await click(user, 'Forget all');
    await user.type((await dialog()).getByRole('textbox'), 'forget');
    await user.click((await dialog()).getByRole('button', { name: 'Go on' }));
    await screen.findByText('Really forget everything?');
    await user.click((await dialog()).getByRole('button', { name: 'Yes, forget everything' }));
    await screen.findByText('3 items are forgotten.');
    expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('not saved yet');
  });

  test('AddOnlyWhenAllowed', async () => {
    memory();
    await open('/safe/viw_memory');
    await screen.findByText('text of mem_1');
    expect(screen.queryByRole('button', { name: /^(Add|Change)$/ })).toBeNull();
    memory({ can_add: true });
    const user = await open('/safe/viw_memory');
    await click(user, 'Add');
    await type('Text', 'likes tea');
    await click(user, 'Save');
    await screen.findByText('likes tea');
  });

  test('can_edit false shows no forgetting', async () => {
    memory({ can_add: true }, { can_edit: false });
    await open('/safe/viw_memory');
    await screen.findByText('text of mem_1');
    expect(screen.queryByRole('button', { name: /Forget|Add|Change/ })).toBeNull();
  });
});

describe('notes and files of a section', () => {
  let paths: string[];
  beforeEach(() => {
    const file = (path: string) => ({
      ...{ id: `fil_${path.length}`, path, kind: 'note', size: 1, version: 1 },
      ...{ changed_at: '2026-12-01T10:00:00Z', deleted_at: null },
    });
    paths = [];
    app.server.use(
      http.get(at(`${SPACE}/files`), ({ request }) => {
        paths.push(new URL(request.url).searchParams.get('prefix') ?? '');
        const files = [file('diary/one.md'), file('diary/old/two.md')];
        return HttpResponse.json({ files, next_after: null });
      }),
    );
  });
  const notes = (over: object = {}, config: object = {}) =>
    sections([view('notes', { source: { folder: 'diary' }, config, ...over })]);

  test('lists its folder only, without the deeper ones', async () => {
    notes();
    await open('/safe/viw_notes');
    await screen.findByRole('button', { name: 'Open diary/one.md' });
    expect(screen.queryByRole('button', { name: /two\.md/ })).toBeNull();
    screen.getByRole('button', { name: 'New note' });
    expect(paths).toContain('diary/');
  });

  test('the home counts the files of the folder only, over all pages', async () => {
    notes();
    app.server.use(
      http.get(at(`${SPACE}/files`), ({ request }) => {
        const first = !new URL(request.url).searchParams.get('after');
        const file = { id: 'fil_1', kind: 'note', size: 1, version: 1, deleted_at: null };
        const paths = first ? ['diary/one.md', 'diary/old/two.md'] : ['diary/three.md'];
        const files = paths.map((path) => ({ ...file, path, changed_at: '2026-12-01T10:00:00Z' }));
        return HttpResponse.json({ files, next_after: first ? 'x' : null });
      }),
    );
    await open('/safe');
    const card = (await screen.findByRole('link', { name: 'Contacts' })).closest('li')!;
    await waitFor(() => expect(card.textContent).toContain('People you know · 2'));
  });

  test('a count of none with more to read shows no number', async () => {
    notes();
    app.server.use(
      http.get(at(`${SPACE}/files`), () => HttpResponse.json({ files: [], next_after: 'x' })),
    );
    await open('/safe');
    const card = (await screen.findByRole('link', { name: 'Contacts' })).closest('li')!;
    await waitFor(() => expect(card.textContent).toContain('People you know'));
    await new Promise((done) => setTimeout(done, 300));
    expect(card.textContent).not.toContain('0+');
  });

  test('can_edit false shows no control that writes', async () => {
    notes({ can_edit: false });
    await open('/safe/viw_notes');
    await screen.findByRole('button', { name: 'Open diary/one.md' });
    expect(screen.queryByRole('button', { name: 'New note' })).toBeNull();
  });

  test('Upload_RefusedType', async () => {
    sections([view('files', { source: { folder: 'diary' }, config: { types: ['image/*'] } })]);
    app.server.use(
      http.get(at(SPACE), () => HttpResponse.json({ bytes: 0, limit_bytes: 1000, files: 0 })),
    );
    const uploads: string[] = [];
    app.server.use(
      http.put(/\/files\/path/, ({ request }) => {
        uploads.push(request.url);
        return refusal(503, 'store_unavailable');
      }),
    );
    const user = await open('/safe/viw_files');
    await click(user, 'Upload a file');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent
      .setup({ applyAccept: false })
      .upload(input, new File(['x'], 'a.txt', { type: 'text/plain' }));
    await screen.findByText('This section does not take this kind of file.');
    await click(user, 'Upload');
    expect(uploads).toEqual([]);
  });
});

/** A form over the first row of the table. */
const form = (config: object = {}) =>
  view('form', {
    source: { file: 'data/main.db', table: 'people', row: 'first' },
    config: { columns: [col('name', 'text'), col('city', 'text')], ...config },
  });
const input = (label: string) =>
  screen.getByLabelText(label, { selector: 'input' }) as HTMLInputElement;
const SAVE = { name: 'Save' };

describe('one row or nothing', () => {
  test('R1: the first save of a form writes no second row beside one of somebody else', async () => {
    db.exec('DELETE FROM people');
    sections([form()]);
    const user = await open('/safe/viw_form');
    await type('name', 'mine');
    meanwhile = other(`INSERT INTO people VALUES ('theirs', 'Kiel', NULL)`);
    await click(user, 'Save');
    await screen.findByText(/Somebody else changed this meanwhile/);
    expect(people()).toMatchObject([{ name: 'theirs' }]);
    expect(input('name').value).toBe('mine');
    expect(screen.queryByText('Saved.')).toBeNull();
    await user.click(screen.getByText('Keep mine'));
    await click(user, 'Continue with this choice');
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(people()).toMatchObject([{ name: 'mine', city: 'Kiel' }]);
  });

  test('R1: after a lost answer changed text adds no second row without a word', async () => {
    sections([table()]);
    const user = await open('/safe/viw_table');
    await click(user, 'Add');
    await type('name', 'Cy');
    broken = true;
    await click(user, 'Save');
    await screen.findByRole('alert');
    broken = false;
    await type('name', 'Cyd');
    await click(user, 'Save');
    await screen.findByText(/It is not known whether your first save/);
    expect(sent).toEqual([]);
    await click(user, 'Save');
    await waitFor(() => expect(people()).toHaveLength(3));
  });

  test.each([
    ['two rows share it', 'name', `UPDATE people SET name = 'Ada'`],
    ['two rows have none', 'extra', 'UPDATE people SET extra = NULL'],
  ])('R2: a key that names no single row, as when %s, is not written by', async (_, key, sql) => {
    db.exec(sql);
    sections([table(undefined, { config: { columns: [col('city', 'text')], key } })]);
    const user = await open('/safe/viw_table');
    await screen.findByText(/Two entries have the same key/);
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    await click(user, 'Bern');
    expect(screen.queryByRole('button', { name: /^(Save|Delete)$/ })).toBeNull();
  });

  test('R2: of two rows that look the same one is deleted', async () => {
    db.exec(`UPDATE people SET name = 'Ada', city = 'Bern'`);
    sections([table()]);
    const user = await open('/safe/viw_table');
    await user.click((await screen.findAllByRole('button', { name: 'Ada' }))[0]!);
    await click(user, 'Delete');
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(people()).toHaveLength(1));
  });

  test('R3: a key is not edited, and the next save still finds the row', async () => {
    sections([form({ key: 'name' })]);
    const user = await open('/safe/viw_form');
    await screen.findByRole('button', SAVE);
    expect(screen.queryByRole('textbox', { name: 'name' })).toBeNull();
    for (const city of ['Rome', 'Kiel']) {
      await type('city', city);
      await click(user, 'Save');
      await waitFor(() => expect(people()[0]).toMatchObject({ city }));
      await screen.findByText('Saved.');
    }
  });

  test('R3: nothing is called saved when no row was written', async () => {
    sections([form()]);
    const user = await open('/safe/viw_form');
    await screen.findByRole('button', SAVE);
    await type('city', 'Rome');
    // Changed without a new version: the statement finds no row that holds what was read.
    meanwhile = () => db.exec(`UPDATE people SET city = 'Kiel' WHERE name = 'Ada'`);
    await click(user, 'Save');
    await screen.findByText(/Somebody else changed this meanwhile/);
    expect(screen.queryByText('Saved.')).toBeNull();
    expect(input('city').value).toBe('Rome');
  });
});

describe('a row number that was given to another row', () => {
  test.each([
    ['the same city', `'Zed', ''`],
    ['another city', `'Zed', 'Kiel'`],
  ])('takes no change without a question (%s)', async (_, values) => {
    db.exec(`UPDATE people SET city = '' WHERE name = 'Ada'`);
    sections([table()]);
    const user = await open('/safe/viw_table');
    await click(user, 'Ada');
    await type('city', 'Rome');
    meanwhile = other(
      `DELETE FROM people WHERE rowid = 1; INSERT INTO people (rowid, name, city) VALUES (1, ${values})`,
    );
    await click(user, 'Save');
    await screen.findByText(/This may be another entry/);
    expect(people()[0]).toMatchObject({ name: 'Zed' });
    expect(screen.queryByText('Saved.')).toBeNull();
    await user.click(screen.getByText('Keep mine'));
    await click(user, 'Continue with this choice');
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(people()[0]).toMatchObject({ name: 'Zed', city: 'Rome' });
    expect(sent.at(-1)!.params).toContain('Zed');
  });

  test('a key that is not shown tells the rows apart', async () => {
    sections([table(undefined, { config: { columns: [col('city', 'text')], key: 'name' } })]);
    const user = await open('/safe/viw_table');
    await click(user, 'Bern');
    await type('city', 'Rome');
    meanwhile = other(`UPDATE people SET name = 'Zed' WHERE rowid = 1`);
    await click(user, 'Save');
    await screen.findByText(/This may be another entry/);
    expect(people()[0]).toMatchObject({ city: 'Bern' });
  });
});

describe('what is typed is what is kept', () => {
  const one = (name: string, input: Parameters<typeof col>[1]) => {
    db.exec('DELETE FROM people');
    db.exec(`INSERT INTO people VALUES ('Ada', 'Bern', NULL)`);
    sections([form({ columns: [col('name', 'text'), col(name, input)] })]);
    return open('/safe/viw_form');
  };
  const stored = () => db.prepare('SELECT CAST(extra AS TEXT) AS extra FROM people').get();

  test('R4: Save waits for a file that is on its way, and a failed one keeps the row', async () => {
    const answers: (() => void)[] = [];
    app.server.use(
      http.put(/\/files\/path/, async () => {
        await new Promise<void>((done) => answers.push(done));
        return refusal(503, 'store_unavailable');
      }),
    );
    // The fetch of Node takes only the files of Node.
    vi.stubGlobal('File', NodeFile);
    onTestFinished(() => void vi.unstubAllGlobals());
    const user = await one('extra', 'file');
    await screen.findByRole('button', SAVE);
    await user.upload(
      document.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(['x'], 'a.txt', { type: 'text/plain' }),
    );
    await screen.findByText('A file is still being uploaded.');
    await type('name', 'Bo');
    expect(screen.getByRole('button', SAVE)).toHaveProperty('disabled', true);
    await waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!();
    await screen.findByRole('alert');
    expect(input('name').value).toBe('Bo');
    expect(sent).toEqual([]);
  });

  test('R6: a year typed digit by digit is taken only when it is whole', async () => {
    const user = await one('extra', 'date_time');
    await screen.findByRole('button', SAVE);
    await type('extra', '0002-12-24T14:05');
    expect(input('extra').value).toBe('0002-12-24T14:05');
    expect(screen.getByRole('button', SAVE)).toHaveProperty('disabled', true);
    await type('extra', '2026-12-24T14:05');
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(String(stored()!['extra'])).toMatch(/^2026-12-24T/);
  });

  test.each([
    ['number', '9007199254740993'],
    ['money', '90071992547409.93'],
  ] as const)('R7: a large %s keeps every digit, read and written', async (kind, typed) => {
    const user = await one('extra', kind);
    await screen.findByRole('button', SAVE);
    await type('extra', typed);
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(stored()).toEqual({ extra: '9007199254740993' });
    await waitFor(() => expect(input('extra').value).toBe(typed));
    await type('name', 'Bo');
    await click(user, 'Save');
    await waitFor(() => expect(people()[0]).toMatchObject({ name: 'Bo' }));
  });

  test('R7: a number that would lose digits is refused in words', async () => {
    await one('extra', 'number');
    await screen.findByRole('button', SAVE);
    await type('extra', '0.1234567890123456789');
    await screen.findByText(/not a number that can be kept exactly/);
    expect(screen.getByRole('button', SAVE)).toHaveProperty('disabled', true);
  });
});

describe('what the schema and a cut answer allow', () => {
  const names = async () =>
    (await screen.findAllByRole('button', { name: /^(Ada|Bo)$/ })).map((one) => one.textContent);

  /** A table whose text or number key the section does not show. */
  const keyed = (type: string) => {
    db.exec(`DROP TABLE people; CREATE TABLE people (id ${type} PRIMARY KEY, name TEXT)`);
    sections([table([col('name', 'text')])]);
    return open('/safe/viw_table');
  };

  test('a text key that is not shown is filled for each new row', async () => {
    const user = await keyed('TEXT');
    for (const name of ['Cy', 'Di']) {
      await click(user, 'Add');
      await type('name', name);
      await click(user, 'Save');
      await screen.findByRole('button', { name });
    }
    const ids = db.prepare('SELECT DISTINCT id FROM people WHERE id IS NOT NULL').all();
    expect(ids).toHaveLength(2);
  });

  test('another key that is not shown cannot be made up, so nothing is added', async () => {
    await keyed('INT');
    await screen.findByText(/it would have no key/);
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
  });

  test('a clash on a first row says that its key is kept', async () => {
    db.exec('DELETE FROM people');
    sections([form({ key: 'name' })]);
    const user = await open('/safe/viw_form');
    await type('name', 'mine');
    meanwhile = other(`INSERT INTO people VALUES ('theirs', 'Kiel', NULL)`);
    await click(user, 'Save');
    await screen.findByText(/a key is not changed/);
    expect(screen.getByRole('alert').textContent).toContain('mine');
  });

  test.each(['rowid', 'ROWID'])('a key called %s is the number of the row', async (key) => {
    sections([table(undefined, { config: { columns: [col('name', 'text')], key } })]);
    await open('/safe/viw_table');
    expect(await names()).toEqual(['Ada', 'Bo']);
  });

  test('a sort by a column that the section does not show is used', async () => {
    const sort = { column: 'City', dir: 'desc' };
    sections([table(undefined, { config: { columns: [col('name', 'text')], sort } })]);
    await open('/safe/viw_table');
    expect(await names()).toEqual(['Bo', 'Ada']);
  });

  test('the rows that a cut answer left out are on the next page', async () => {
    cut = 1;
    sections([table()]);
    const user = await open('/safe/viw_table');
    expect(await names()).toEqual(['Ada']);
    await click(user, 'Next page');
    await waitFor(async () => expect(await names()).toEqual(['Bo']));
  });

  test('a required yes or no that was not touched is saved as no', async () => {
    db.exec('DELETE FROM people');
    sections([
      form({ columns: [col('name', 'text'), col('extra', 'yes_no', { required: true })] }),
    ]);
    const user = await open('/safe/viw_form');
    await click(user, 'Save');
    await screen.findByText('Saved.');
    expect(db.prepare('SELECT extra FROM people').get()).toEqual({ extra: 0 });
  });
});

describe('a shared space, search and the address of a file', () => {
  const SHARED = '/muninn/v1/spaces/spc_1';
  const note = { id: 'fil_1', path: 'diary/one.md', kind: 'note', size: 11, version: 1 };
  const facts = { ...note, media_type: 'text/markdown', sha256: '', changed_by: 'usr_2', tags: [] };
  const file = { ...facts, changed_at: '2026-12-01T10:00:00Z', deleted_at: null };
  let asked: string[];
  const shared = (space: object = {}) => {
    asked = [];
    sections([view('notes', { source: { folder: 'diary', space: 'spc_1' } })]);
    app.server.use(
      http.get(at('/muninn/v1/spaces'), () =>
        HttpResponse.json({ spaces: [{ id: 'spc_1', write: false, ...space }] }),
      ),
      http.get(at(`${SHARED}/files`), ({ request }) => {
        const { pathname, searchParams } = new URL(request.url);
        asked.push(`${pathname} ${searchParams.get('limit')}`);
        return HttpResponse.json({ files: [file], next_after: null });
      }),
      http.get(at(SHARED), () => HttpResponse.json({ head: 1 })),
      // A server without the route of the facts.
      http.get(at(`${SHARED}/files/:id/facts`), () => refusal(404, 'not_found')),
      http.get(at(`${SHARED}/files/fil_1`), () => new HttpResponse('their words')),
      http.get(at(`${SHARED}/files/fil_1/versions`), () => HttpResponse.json({ versions: [] })),
      http.get(at(`${SHARED}/refs/fil_1/out`), () => HttpResponse.json({ refs: [], unread: [] })),
      http.get(at(`${SHARED}/refs/fil_1/in`), () =>
        HttpResponse.json({ refs: [], next_after: null }),
      ),
    );
  };

  test('one that may only be read is listed and read, with no control that writes', async () => {
    shared();
    const user = await open('/safe/viw_notes');
    await click(user, 'Open diary/one.md');
    await screen.findByText('their words');
    expect(screen.queryByRole('button', { name: /^(Edit|Rename|Delete|New note)$/ })).toBeNull();
    expect(asked.length).toBeGreaterThan(0);
  });

  test('one that the person may write in has them', async () => {
    shared({ write: true });
    await open('/safe/viw_notes');
    await screen.findByRole('button', { name: 'New note' });
  });

  test('the address of a file opens it', async () => {
    shared();
    await open('/safe/viw_notes/fil_1');
    await screen.findByText('their words');
  });

  test('an item that is gone is said', async () => {
    shared();
    await open('/safe/viw_notes/fil_gone');
    await screen.findByText('This is not there any more.');
  });

  const facts1 = (over: object) =>
    app.server.use(
      http.get(at(`${SHARED}/files/:id/facts`), () => HttpResponse.json({ ...file, ...over })),
    );

  test('the facts of a file open it without a walk through its folder', async () => {
    shared();
    facts1({});
    await open('/safe/viw_notes/fil_1');
    await screen.findByText('their words');
    // A walk asks for 200 at once.
    expect(asked.filter((one) => one.endsWith(' 200'))).toEqual([]);
  });

  test.each([
    ['of another folder', { path: 'work/b.md' }, 'This file is not part of this section.'],
    ['in the trash', { deleted_at: '2026-12-02T10:00:00Z' }, 'This is not there any more.'],
  ])('a file %s is not shown under the address', async (_, over, words) => {
    shared();
    facts1(over);
    await open('/safe/viw_notes/fil_1');
    await screen.findByText(words);
    expect(screen.queryByText('their words')).toBeNull();
  });

  test('a file that was not reached is not called gone', async () => {
    shared();
    app.server.use(
      http.get(at(`${SHARED}/files`), () => HttpResponse.json({ files: [], next_after: 'more' })),
    );
    await open('/safe/viw_notes/fil_1');
    await screen.findByText(/not found among the first 5,000/);
    expect(screen.queryByText('This is not there any more.')).toBeNull();
  });

  test('an entry from before shows what its address names, not the file of another', async () => {
    shared();
    await open('/safe/viw_notes/fil_1');
    await screen.findByText('their words');
    // As the back button after a reload: an entry of another visit, with the address of the list.
    window.history.pushState({ usr: { visit: 'before', place: 3 } }, '', '/safe/viw_notes');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    await screen.findByRole('button', { name: 'Open diary/one.md' });
    expect(screen.queryByText('their words')).toBeNull();
  });

  test('a search says what it may have left out', async () => {
    shared();
    const hit = { file: 'fil_2', path: 'diary/old/two.md', version: 1, heading: '', score: 1 };
    app.server.use(
      http.get(at(SHARED), () => HttpResponse.json({ head: 9 })),
      http.post(at(`${SHARED}/search`), () =>
        HttpResponse.json({ hits: [{ ...hit, text: 'deeper' }], commit: 1, meaning: true }),
      ),
    );
    const user = await open('/safe/viw_notes');
    await type('Search', 'tea');
    await click(user, 'Search');
    await screen.findByText('The newest changes may be missing from the search.');
    screen.getByText('There may be more than is shown here.');
  });

  test('a section of files says that only texts are searched', async () => {
    shared();
    app.server.use(
      http.get(at('/muninn/v1/views'), () =>
        HttpResponse.json({
          views: [view('files', { source: { folder: 'diary', space: 'spc_1' } })],
        }),
      ),
      http.post(at(`${SHARED}/search`), () =>
        HttpResponse.json({ hits: [], commit: 1, meaning: true }),
      ),
    );
    const user = await open('/safe/viw_files');
    await type('Search', 'invoice');
    await click(user, 'Search');
    await screen.findByText(/Only texts are searched/);
  });

  /** Every write of the portal, noted with the space that it names. */
  const writing = async () => {
    const form = await new Response(new URLSearchParams('a=1')).formData();
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FormData', form.constructor);
    onTestFinished(() => void vi.unstubAllGlobals());
    const writes: string[] = [];
    const answer = ({ request }: { request: Request }) => {
      writes.push(`${request.method} ${new URL(request.url).pathname}`);
      const made = { ...file, path: 'diary/new.md', size: 0 };
      return HttpResponse.json({ file: made, files: [made], version: 2, commit: 2 });
    };
    app.server.use(
      http.put(/\/muninn\/.*\/files\//, answer),
      http.post(/\/muninn\/.*\/(commits|move|restore)$/, answer),
      http.delete(/\/muninn\/.*\/files\//, answer),
    );
    return writes;
  };
  const inShared = (writes: string[]) => {
    expect(writes.filter((one) => !one.includes('/spaces/spc_1/'))).toEqual([]);
  };

  test('a new note, a rename, a save, a delete and its undo go to the shared space', async () => {
    shared({ write: true });
    const writes = await writing();
    const user = await open('/safe/viw_notes');
    await click(user, 'New note');
    await type('Name', 'new');
    await click(user, 'Make the note');
    await waitFor(() => expect(writes).toHaveLength(1));

    const again = await open('/safe/viw_notes/fil_1');
    await click(again, 'Rename or move');
    await type('Name', 'diary/other.md');
    await click(again, 'Save the name');
    await waitFor(() => expect(writes).toHaveLength(2));

    const third = await open('/safe/viw_notes/fil_1');
    await click(third, 'Edit');
    await type('Text of the note', 'mine');
    await click(third, 'Save');
    await waitFor(() => expect(writes).toHaveLength(3));

    const fourth = await open('/safe/viw_notes/fil_1');
    await click(fourth, 'Move to the trash');
    await click(fourth, 'Undo');
    await waitFor(() => expect(writes).toHaveLength(5));
    expect(writes.map((one) => one.split(' ')[0])).toEqual([
      'PUT',
      'POST',
      'POST',
      'DELETE',
      'POST',
    ]);
    inShared(writes);
  });

  test('an upload goes to the shared space', async () => {
    shared({ write: true });
    const writes = await writing();
    app.server.use(
      http.get(at('/muninn/v1/views'), () =>
        HttpResponse.json({
          views: [view('files', { source: { folder: 'diary', space: 'spc_1' } })],
        }),
      ),
      http.get(at(SHARED), () => HttpResponse.json({ bytes: 0, limit_bytes: 1000, head: 1 })),
    );
    const user = await open('/safe/viw_files');
    await click(user, 'Upload a file');
    await user.upload(await screen.findByLabelText('File'), new File(['x'], 'a.txt'));
    await click(user, 'Upload');
    await waitFor(() => expect(writes).toHaveLength(1));
    inShared(writes);
  });

  test('nothing of one person is seen by the next, not for a moment', async () => {
    const of = (title: string) => () =>
      HttpResponse.json({ views: [view('notes', { title: { en: title } })] });
    shared();
    app.server.use(
      http.get(at('/muninn/v1/views'), of('Of the first')),
      http.get(at(`${SPACE}/files`), () => HttpResponse.json({ files: [], next_after: null })),
    );
    await open('/safe');
    await screen.findByRole('link', { name: 'Of the first' });
    app.close();
    app.server.use(http.get(at('/muninn/v1/views'), of('Of the second')));
    let seen = false;
    const watch = new MutationObserver(() => {
      seen ||= document.body.textContent.includes('Of the first');
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    onTestFinished(() => watch.disconnect());
    await open('/safe');
    await screen.findByRole('link', { name: 'Of the second' });
    expect(seen).toBe(false);
  });

  test('a kept list is never given to another person', async () => {
    let reads = 0;
    app.server.use(
      http.get(/\/muninn\/v1\/views$/, () => {
        reads += 1;
        return HttpResponse.json({ views: [] });
      }),
    );
    const owner = {};
    await readKept(owner, 'usr_1');
    await readKept(owner, 'usr_1');
    await readKept(owner, 'usr_2');
    expect(reads).toBe(2);
  });

  test('a search without a hit says so, and that only words were searched', async () => {
    shared();
    const bodies: unknown[] = [];
    app.server.use(
      http.post(at(`${SHARED}/search`), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ hits: [], commit: 1, meaning: false });
      }),
    );
    const user = await open('/safe/viw_notes');
    await type('Search', 'tea');
    await click(user, 'Search');
    await screen.findByText('Nothing was found.');
    screen.getByText('Only the words were searched, not their meaning.');
    expect(bodies).toEqual([{ q: 'tea', k: 50, prefix: 'diary/', kinds: ['note'] }]);
  });

  test('a hit opens its file', async () => {
    shared();
    const hit = { file: 'fil_1', path: 'diary/one.md', version: 1, heading: '', score: 1 };
    app.server.use(
      http.post(at(`${SHARED}/search`), () =>
        HttpResponse.json({ hits: [{ ...hit, text: 'a piece' }], commit: 1, meaning: true }),
      ),
    );
    const user = await open('/safe/viw_notes');
    await type('Search', 'tea');
    await click(user, 'Search');
    await click(user, 'one.md');
    await screen.findByText('their words');
  });

  test('the list of sections is asked for once within a minute', async () => {
    shared();
    let reads = 0;
    app.server.use(
      http.get(at('/muninn/v1/views'), () => {
        reads += 1;
        return HttpResponse.json({ views: [view('notes', { source: { folder: 'diary' } })] });
      }),
      http.get(at(`${SPACE}/files`), () => HttpResponse.json({ files: [], next_after: null })),
    );
    const user = await open('/safe');
    await user.click(await screen.findByRole('link', { name: 'Contacts' }));
    await screen.findByText('No notes yet.', undefined, { timeout: 3000 }).catch(() => undefined);
    await screen.findByRole('button', { name: 'New note' });
    expect(reads).toBe(1);
  });
});

test('a section that needs a newer template is not available yet', async () => {
  sections([table(undefined, { min_template_version: 2 })]);
  app.server.use(http.get(at(SPACE), () => HttpResponse.json({ template: { version: 1 } })));
  await open('/safe/viw_table');
  await screen.findByText('Not available yet.');
});

test('the home leaves out a section whose template is not reached', async () => {
  sections([table(), view('form', { title: { en: 'Later' }, min_template_version: 2 })]);
  app.server.use(
    http.get(at(SPACE), () =>
      HttpResponse.json({ bytes: 0, limit_bytes: 1000, files: 0, template: { version: 1 } }),
    ),
  );
  keepSession();
  await app.open('/safe');
  await screen.findByRole('link', { name: 'Contacts' });
  expect(screen.queryByRole('link', { name: 'Later' })).toBeNull();
});

test('an address of no section is not found', async () => {
  sections([]);
  keepSession();
  await app.open('/safe/viw_nope');
  await screen.findByRole('heading', { name: 'Page not found' });
});
