// @vitest-environment jsdom
// The pages of the safe against a fake Muninn (mocks/muninn.ts). No running one was asked.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { http, HttpResponse } from 'msw';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { portal } from './mocks/app';
import { at, keepSession } from './mocks/fake';
import { muninn, refusal, type Answer } from './mocks/muninn';

const app = portal();
let store: ReturnType<typeof muninn>;
let printed: unknown[] = [];
let saved: { name: string; type: string; text: string }[] = [];

const FILES = '/muninn/v1/spaces/me/files';

// The page of the tests has bodies of its own, which the fetch of Node does not know. In a browser
// they are of one kind (app/e2e/safe.spec.ts).
beforeAll(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  const form = await new Response(new URLSearchParams('a=1')).formData();
  vi.stubGlobal('FormData', form.constructor);
});
afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  store = muninn();
  printed = [];
  saved = [];
  app.server.use(
    http.all(at('/muninn/v1/*'), async ({ request }) => {
      const answer = await store.answer({
        method: request.method,
        url: request.url.slice(window.location.origin.length),
        headers: Object.fromEntries(request.headers),
        body: new Uint8Array(await request.arrayBuffer()),
      });
      return new HttpResponse(answer.body ?? null, answer);
    }),
  );
  let blob: Blob | undefined;
  URL.createObjectURL = (one) => {
    blob = one instanceof Blob ? one : undefined;
    return 'blob:x';
  };
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const file = { name: this.download, type: blob?.type ?? '', text: '' };
    saved.push(file);
    void blob?.text().then((text) => (file.text = text));
  });
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...words) => void printed.push(...words));
  }
});

afterEach(() => {
  expect(printed.map(String)).toEqual([]);
});

type User = ReturnType<typeof userEvent.setup>;

async function open(path: string): Promise<User> {
  keepSession();
  await app.open(path);
  await screen.findByRole('heading', { level: 1 });
  return userEvent.setup();
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (user: User, name: string | RegExp) => user.click(await button(name));
const title = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });
const field = async (name: string) => {
  const found = await screen.findByLabelText(name);
  if (found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement) return found;
  throw new Error(`${name} is no field`);
};
/** Types over what a field holds; without the special keys of user-event. */
const write = async (name: string, text: string) =>
  void fireEvent.change(await field(name), { target: { value: text } });
const page = () => document.body.textContent;
const opened = async (path: string, name: string) => {
  const user = await open(path);
  await click(user, `Open ${name}`);
  await title(name);
  return user;
};

/** Everything that outlives a page or leaves it by another way than its request. */
const outside = () =>
  [
    window.location.href,
    document.title,
    JSON.stringify(window.history.state),
    JSON.stringify({ ...window.sessionStorage }),
    JSON.stringify({ ...window.localStorage }),
    app.went.join(' '),
  ].join('\n');

async function accessible() {
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((one) => `${one.id}: ${one.help}`)).toEqual([]);
}

/** An answer that comes when the test says so. */
function later() {
  let come: () => void = () => {};
  const wait = new Promise<void>((resolve) => (come = resolve));
  return { come: () => come(), then: async (): Promise<undefined> => void (await wait) };
}

describe('the home', () => {
  test('Home_Counts', async () => {
    store.add('a.md', 'x'.repeat(1500));
    store.add('work/b.md');
    store.add('photo.png');
    const user = await open('/safe');
    await title('My files');
    expect(await screen.findByText('2 notes')).toBeTruthy();
    expect(await screen.findByText('3 files')).toBeTruthy();
    expect(page()).toContain('Your files take 1.5 kB of 1 GB, with older versions and the trash.');
    await accessible();
    await user.click(screen.getByRole('link', { name: 'Notes' }));
    expect(document.activeElement).toBe(await title('Notes'));
    expect(window.location.pathname).toBe('/safe/notes');
  });

  test('more notes than are counted', async () => {
    for (let n = 0; n < 101; n += 1) store.add(`${n}.md`);
    await open('/safe');
    expect(await screen.findByText('100+ notes')).toBeTruthy();
    expect(await screen.findByText('101 files')).toBeTruthy();
  });

  test('a space that cannot be opened is said as what it is, without the words of the server', async () => {
    store.fault(/./, () => refusal(409, 'space_not_opened'));
    await open('/safe');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('the key that protects them is missing');
    expect(page()).not.toContain('secret server words');
    expect(page()).not.toMatch(/\d (files|notes)/);
    await accessible();
  });

  test('a copy of everything is saved as a file, or not at all', async () => {
    const user = await open('/safe');
    await click(user, 'Download all my files');
    await screen.findByText('The copy was given to the browser to save.');
    await waitFor(() =>
      expect(saved).toEqual([
        { name: 'my-files.tar.gz', type: 'application/gzip', text: 'archive' },
      ]),
    );

    // One that breaks off in the middle is tried in a browser: here it is no answer at all.
    app.server.use(http.get(at('/muninn/v1/spaces/me/export'), () => HttpResponse.error()));
    await click(user, 'Download all my files');
    expect((await screen.findByRole('alert')).textContent).toContain('The service did not answer.');
    expect(saved).toHaveLength(1);
    expect(screen.queryByText('The copy was given to the browser to save.')).toBeNull();
  });

  test('an unknown part is no page', async () => {
    for (const path of ['/safe/other', '/safe/notes/fil_000001']) {
      await open(path);
      await title('Page not found');
    }
  });
});

describe('a list', () => {
  test.each([
    ['/safe/notes', 'No notes here. Press “New note” to write one.'],
    ['/safe/files', 'No files here. Press “Upload a file” to add one.'],
    ['/safe/trash', 'The trash is empty.'],
  ])('%s, when there is nothing', async (path, words) => {
    await open(path);
    expect(await screen.findByText(words)).toBeTruthy();
    await accessible();
  });

  test('notes are notes, the trash is the trash', async () => {
    store.add('a.md');
    store.add('b.txt');
    store.trash(store.add('old.md').id);
    await open('/safe/notes');
    await button('Open a.md');
    expect(page()).not.toMatch(/b\.txt|old\.md/);
    await open('/safe/files');
    await button('Open b.txt');
    expect(page()).not.toContain('old.md');
    await open('/safe/trash');
    await button('Open old.md');
    expect(page()).toMatch(/0 bytes, deleted Jan 1, 2026|0 bytes, deleted 1 Jan 2026/);
    expect(page()).not.toContain('b.txt');
  });

  test('a folder is opened and left by the keyboard, and its name stays on the page', async () => {
    store.add('work/plans & more/a.md');
    store.add('work/b.md');
    store.add('z.md');
    const user = await open('/safe/files');
    const folder = await screen.findAllByRole('button', { name: 'Open the folder work/' });
    folder[0]!.focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(await title(/^Files in .*work\//));
    await button('Open work/b.md');
    await click(user, 'Open the folder work/plans & more/');
    await title(/plans & more/);
    await waitFor(() => expect(screen.queryByRole('button', { name: /b\.md/ })).toBeNull());
    expect(store.asked.at(-1)!.url).toContain('prefix=work%2Fplans+%26+more%2F');
    await accessible();
    expect(outside()).not.toMatch(/work|plans/);
    const trail = within(screen.getByRole('navigation', { name: 'Where you are' }));
    await user.click(trail.getByRole('button', { name: 'Files' }));
    await button('Open z.md');
    window.history.back();
    await title(/plans & more/);
  });

  test('a large folder comes a page at a time, never more than 50 rows', async () => {
    for (let n = 100; n < 220; n += 1) store.add(`${n}.txt`);
    const user = await open('/safe/files');
    const rows = () => screen.getAllByRole('button', { name: /^Open \d/ }).length;
    await button('Open 100.txt');
    expect(rows()).toBe(50);
    expect(screen.queryByRole('button', { name: 'Page before' })).toBeNull();
    await click(user, 'Next page');
    await button('Open 150.txt');
    expect(rows()).toBe(50);
    expect(page()).toContain('Page 2, 50 on it');
    await click(user, 'Next page');
    await button('Open 200.txt');
    expect(rows()).toBe(20);
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
    await click(user, 'Page before');
    await button('Open 150.txt');
  });

  test('a misleading name cannot pass for another, and is never markup', async () => {
    const names = [
      'bill\u202Efdp.exe',
      '<img src=x onerror=alert(1)>.txt',
      '$t(common.help){{n}}.txt',
    ];
    for (const name of names) store.add(name);
    await open('/safe/files');
    await button('Open bill[U+202E]fdp.exe');
    // The name that is seen, not only the one that is read out.
    expect(page()).toContain('bill[U+202E]fdp.exe');
    expect(page()).not.toContain('\u202E');
    await button('Open <img src=x onerror=alert(1)>.txt');
    await button('Open $t(common.help){{n}}.txt');
    expect(document.querySelector('main img')).toBeNull();
    for (const one of document.querySelectorAll('[data-file]')) {
      expect(one.closest('bdi')).toBeTruthy();
    }
  });

  test('back from a file gives the focus to it', async () => {
    store.add('a.txt');
    store.add('b.txt');
    const user = await opened('/safe/files', 'b.txt');
    expect(document.activeElement).toBe(await title('b.txt'));
    expect(window.location.pathname).toBe('/safe/files');
    window.history.back();
    await title('Files');
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Open b.txt'),
    );
    await user.keyboard('{Enter}');
    await title('b.txt');
  });

  test('a list that cannot be read offers to try again', async () => {
    store.add('a.txt');
    store.fault(/./, () => refusal(503, 'store_unavailable', { store: 'object' }));
    const user = await open('/safe/files');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The service is not available right now. Try again later.',
    );
    expect(page()).not.toContain('No files here');
    store.fine();
    await click(user, 'Try again');
    await button('Open a.txt');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a new note', () => {
  test('is made from its name, with the ending, and opened to be written', async () => {
    const user = await open('/safe/notes');
    await click(user, 'New note');
    await write('Name', 'work/a?b #1 %2f..é سلام');
    await click(user, 'Make the note');
    const text = await field('Text of the note');
    expect(document.activeElement).toBe(text);
    const [put] = store.sent(/^PUT/);
    const path = 'work/a?b #1 %2f..é سلام.md';
    expect(put!.url).toBe(`${FILES}/path%3A${encodeURIComponent(path)}`);
    expect(put!.headers['odin-base']).toBe('0');
    expect(put!.headers['content-type']).toBe('text/markdown');
    await title(path);
    await accessible();
    expect(outside()).not.toContain('work');
  });

  test('a name that is refused says why, and what was typed stays', async () => {
    store.add('Plan.md');
    const user = await open('/safe/notes');
    await click(user, 'New note');
    await click(user, 'Make the note');
    expect(screen.getByRole('alert').textContent).toBe('Give a name.');
    for (const [name, why] of [
      ['../plan', 'A name of only one or two dots is not allowed.'],
      ['a//b', 'A part of the name is empty'],
      ['plan', 'There is a file with a name that differs only in capital letters.'],
      ['Plan', 'There is a file with this name already.'],
    ] as const) {
      await write('Name', name);
      await click(user, 'Make the note');
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(why));
      expect((await field('Name')).value).toBe(name);
    }
    expect(store.sent(/^PUT/).every((one) => one.headers['odin-base'] === '0')).toBe(true);
  });

  test('a form that is sent twice makes one note', async () => {
    const wait = later();
    store.fault(/^PUT/, wait.then);
    const user = await open('/safe/notes');
    await click(user, 'New note');
    await write('Name', 'a');
    const form = (await field('Name')).form!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    wait.come();
    await title('a.md');
    expect(store.sent(/^PUT/)).toHaveLength(1);
  });

  test('a broken sign in a name is said here, because it cannot be sent', async () => {
    const user = await open('/safe/notes');
    await click(user, 'New note');
    await write('Name', 'a\uD800');
    await click(user, 'Make the note');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The name holds a broken sign.',
    );
    expect(store.sent(/^PUT/)).toEqual([]);
  });

  test('hidden signs in a typed name are shown before it is made', async () => {
    const user = await open('/safe/notes');
    await click(user, 'New note');
    await write('Name', 'a\u200Bb');
    expect(page()).toContain('a[U+200B]b');
    await click(user, 'Cancel');
    // A name was typed, so it is asked about.
    await click(user, 'Leave');
    expect(document.activeElement).toBe(await button('New note'));
  });
});

describe('a note', () => {
  const editing = async (text = 'one\ntwo\nthree\nfour\nfive') => {
    const file = store.add('a.md', text);
    const user = await opened('/safe/notes', 'a.md');
    await click(user, 'Edit');
    await field('Text of the note');
    return { file, user };
  };

  test('is shown as it will read; text beyond the bound is not read', async () => {
    store.add('a.md', `# Head\n\n${'word '.repeat(60_000)}`);
    const user = await opened('/safe/notes', 'a.md');
    await screen.findByRole('heading', { level: 3, name: 'Head' });
    expect(page()).toContain('Only the first 262.1 kB are shown.');
    expect(page()).toContain('Notes of more than 262.1 kB cannot be edited here.');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    const [read] = store.sent(/^GET .*fil_\d+\?/);
    expect(read!.url).toBe(`${FILES}/fil_000001?version=1`);
    expect(read!.headers['range']).toBe('bytes=0-262143');
    expect(user).toBeTruthy();
    await accessible();
  });

  test('Note_SavesOnPress_WithBase, by its id, and says so only after the answer', async () => {
    const { file, user } = await editing();
    const wait = later();
    store.fault(/commits/, wait.then);
    expect(await button('Save')).toHaveProperty('disabled', true);
    await write('Text of the note', 'mine');
    expect(page()).toContain('Not saved yet.');
    expect(store.sent(/commits/)).toEqual([]);
    const save = await button('Save');
    await user.click(save);
    await user.click(save);
    expect(page()).not.toContain('Saved as version');
    // What is typed while the answer is on its way is not saved with it.
    await write('Text of the note', 'mine and more');
    wait.come();
    await screen.findByText('Saved as version 2.');
    expect(store.sent(/commits/)).toHaveLength(1);
    expect(store.textOf(file.id)).toBe('mine');
    expect(page()).toContain('Not saved yet.');
    await click(user, 'Save');
    await screen.findByText('Saved as version 3.');
    expect(store.textOf(file.id)).toBe('mine and more');
    await waitFor(() => expect(page()).not.toContain('Not saved yet.'));
    await accessible();
    await click(user, 'Stop editing');
    await screen.findByText('mine and more');
    expect(document.activeElement).toBe(await button('Edit'));
  });

  test('an answer that was lost: not said to be saved, and the same save is not made twice', async () => {
    const { file, user } = await editing();
    await write('Text of the note', 'mine');
    app.server.use(
      http.post(
        at('/muninn/v1/spaces/me/commits'),
        async ({ request }) => {
          await store.answer({
            method: 'POST',
            url: '/muninn/v1/spaces/me/commits',
            headers: Object.fromEntries(request.headers),
            body: new Uint8Array(await request.arrayBuffer()),
          });
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    store.fault(/^GET /, () => refusal(503, 'store_unavailable'));
    await click(user, 'Save');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The service did not say whether this was done.',
    );
    expect(page()).not.toContain('Saved as version');
    store.fine();
    await click(user, 'Save');
    await screen.findByText('Saved as version 2.');
    const keys = store.sent(/commits/).map((one) => one.headers['idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
    expect(store.file(file.id)!.version).toBe(2);
  });

  test('Note_Conflict_MergesDifferentLines, and sends nothing that was not read', async () => {
    const { file, user } = await editing();
    store.save(file.id, 'one\ntwo\nthree\nfour\nFIVE of theirs');
    await write('Text of the note', 'ONE of mine\ntwo\nthree\nfour\nfive');
    await click(user, 'Save');
    await screen.findByText('Version 2 was saved somewhere else while you wrote');
    const both = 'ONE of mine\ntwo\nthree\nfour\nFIVE of theirs';
    expect((await field('Text of the note')).value).toBe(both);
    expect(page()).toContain('Nothing of yours is saved yet.');
    expect(store.file(file.id)!.version).toBe(2);
    await accessible();
    await click(user, 'Save');
    await screen.findByText('Saved as version 3.');
    expect(store.textOf(file.id)).toBe(both);
    expect(page()).not.toContain('while you wrote');
  });

  test('Note_Conflict_SameLines_AsksUser: mine', async () => {
    const { file, user } = await editing('one');
    store.save(file.id, 'theirs');
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    expect((await field('The text of version 2')).value).toBe('theirs');
    expect((await field('Text of the note')).value).toBe('mine');
    expect(store.textOf(file.id)).toBe('theirs');
    await accessible();
    await click(user, 'Save mine as version 3');
    await screen.findByText('Saved as version 3.');
    expect(store.textOf(file.id)).toBe('mine');
    expect(screen.queryByLabelText('The text of version 2')).toBeNull();
  });

  test('Note_Conflict_SameLines_AsksUser: theirs', async () => {
    const { file, user } = await editing('one');
    store.save(file.id, 'theirs');
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await click(user, 'Drop mine and take version 2');
    expect((await field('Text of the note')).value).toBe('theirs');
    expect(await button('Save')).toHaveProperty('disabled', true);
    expect(store.file(file.id)!.version).toBe(2);
  });

  test('a save that had arrived without an answer is not called the work of somebody else', async () => {
    const { file, user } = await editing('one');
    store.fault(/^GET /, () => refusal(503, 'store_unavailable'));
    store.fault(/commits/, () => {
      // It was done, and the answer was lost.
      if (store.file(file.id)!.version === 1) store.save(file.id, 'mine');
      return refusal(500, 'internal_error');
    });
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    expect((await screen.findByRole('alert')).textContent).toContain('did not say');
    store.fine();
    await write('Text of the note', 'mine and more');
    await click(user, 'Save');
    await screen.findByText('Saved as version 2.');
    expect(page()).toContain('Not saved yet.');
    expect(page()).not.toMatch(/somewhere else/);
    await click(user, 'Save');
    await screen.findByText('Saved as version 3.');
    expect(store.textOf(file.id)).toBe('mine and more');
  });

  test('a clash that cannot be read:nothing is written and nothing is lost', async () => {
    const { file, user } = await editing('one');
    store.save(file.id, 'theirs');
    store.fault(/refs/, () => refusal(503, 'store_unavailable'));
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The service is not available right now.');
    expect(screen.queryByRole('button', { name: /^Save mine/ })).toBeNull();
    expect((await field('Text of the note')).value).toBe('mine');
    store.fine();
    await click(user, 'Save');
    await field('The text of version 2');
    expect(store.textOf(file.id)).toBe('theirs');
  });

  test('a note that went away while it was written:the text can be saved as a new one', async () => {
    const { file, user } = await editing('one');
    store.trash(file.id);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await screen.findByText('Your text could not be saved in this note');
    expect((await field('Text of the note')).value).toBe('mine');
    await click(user, 'Save as a new note');
    await write('Name', 'a 2');
    await click(user, 'Make the note');
    await title('a 2.md');
    expect(store.textOf('fil_000002')).toBe('mine');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('references that an application attached are not lost by a save', async () => {
    const stated = { how: 'stated' as const, file: null, name: '', heading: '' };
    const file = store.add('a.md', 'one');
    store.kept(file.id).out = [{ ...stated, broken: false, hidden: true }];
    const user = await opened('/safe/notes', 'a.md');
    await screen.findByText(/An application has attached references/);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(user).toBeTruthy();
    store.drop(file.id);

    const { file: other, user: again } = await editing('one');
    store.save(other.id, 'theirs');
    store.kept(other.id).out = [{ ...stated, broken: false, hidden: true }];
    await write('Text of the note', 'mine');
    await click(again, 'Save');
    await screen.findByText(/Save your text as a new note\./);
    expect(screen.queryByRole('button', { name: /^Save( mine.*)?$/ })).toBeNull();
    expect(store.textOf(other.id)).toBe('theirs');
  });

  test('a note whose bytes are no text is not shown and not edited', async () => {
    store.add('a.md', new Uint8Array([0x61, 0xff, 0xfe, 0x62]));
    await opened('/safe/notes', 'a.md');
    await screen.findByText(/^This is not text that can be shown here\./);
    expect(page()).not.toContain('\uFFFD');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  test('the ends of lines stay; mixed ones are not edited', async () => {
    const { file, user } = await editing('one\r\ntwo');
    await write('Text of the note', 'one\ntwo\nthree');
    await click(user, 'Save');
    await screen.findByText('Saved as version 2.');
    expect(store.textOf(file.id)).toBe('one\r\ntwo\r\nthree');
    store.add('b.md', 'one\r\ntwo\nthree');
    await opened('/safe/notes', 'b.md');
    await screen.findByText(/end in different ways/);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  test.each<[Answer, string]>([
    [refusal(413, 'space_full'), 'Your space is full, so nothing was saved.'],
    [refusal(413, 'file_too_large'), 'This is larger than one file may be here.'],
    [refusal(409, 'space_not_opened'), 'Nothing was changed, and an administrator has been told.'],
    [refusal(503, 'space_not_made'), 'The place for your files could not be made.'],
    [refusal(503, 'store_unavailable', { store: 'object' }), 'did not say whether this was done'],
    [refusal(500, 'internal_error'), 'did not say whether this was done'],
    [{ status: 413, body: '<html>' }, 'This is larger than one file may be here.'],
    [{ status: 502, body: '<html>' }, 'did not say whether this was done'],
    [{ status: 200, body: 'cut' }, 'did not say whether this was done'],
    [
      refusal(429, 'rate_limited', { retry_after: 7 }, { 'retry-after': '7' }),
      'Too many requests at once. Try again in 7 seconds.',
    ],
  ])('a refused save keeps the text and says why: %j', async (answer, words) => {
    const { user } = await editing('one');
    store.fault(/commits/, () => answer);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    expect((await screen.findByRole('alert')).textContent).toContain(words);
    expect((await field('Text of the note')).value).toBe('mine');
    // Only a clear refusal says that nothing was saved.
    expect(page().includes('Not saved yet.')).toBe(!words.startsWith('did not say'));
    expect(page()).not.toMatch(/Saved as version|secret server words/);
  });

  test('leaving unsaved text asks once; staying keeps it, leaving drops it', async () => {
    const { file, user } = await editing('one');
    await write('Text of the note', 'mine');
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closing()).toBe(true);
    for (const leave of [
      () => user.click(screen.getByRole('link', { name: 'Security' })),
      () => window.history.back(),
    ]) {
      await leave();
      const dialog = within(await screen.findByRole('dialog', { name: 'Leave this page?' }));
      expect(
        dialog.getByText('Your text is not saved. If you leave now, it is lost.'),
      ).toBeTruthy();
      await user.click(dialog.getByRole('button', { name: 'Stay' }));
      expect((await field('Text of the note')).value).toBe('mine');
    }
    await user.click(screen.getByRole('link', { name: 'Security' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Leave' }));
    await title('Security');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(closing()).toBe(false);
    expect(store.textOf(file.id)).toBe('one');
    expect(`${document.body.innerHTML}${outside()}`).not.toMatch(/mine|a\.md/);
  });

  const question = async (words: RegExp) => {
    const dialog = within(await screen.findByRole('dialog', { name: 'Leave this page?' }));
    expect(dialog.getByText(words)).toBeTruthy();
    return dialog;
  };
  const link = { how: 'link' as const, heading: '', broken: false, hidden: false };
  /** The next saves arrive, and their answers do not. While `blind` nothing can be read either. */
  const lostAnswer = (id: string, text: string, blind: boolean) => {
    if (blind) store.fault(/^GET /, () => refusal(503, 'store_unavailable'));
    store.fault(/commits/, () => {
      if (store.file(id)!.version === 1) store.save(id, text);
      return refusal(500, 'internal_error');
    });
  };

  test('kept: "back" asks also when a sign-in ended on the list', async () => {
    store.add('a.md', 'one');
    const user = await open('/safe/notes');
    // What auth/oidc.ts does after a sign-in.
    window.history.replaceState(null, '', '/safe/notes');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await click(user, 'Open a.md');
    await click(user, 'Edit');
    await write('Text of the note', 'mine');
    window.history.back();
    const dialog = await question(/^Your text is not saved/);
    await user.click(dialog.getByRole('button', { name: 'Stay' }));
    expect((await field('Text of the note')).value).toBe('mine');
  });

  test('kept: the link to the content and a changed # leave the text where it is', async () => {
    const { user } = await editing('one');
    await write('Text of the note', 'mine');
    await user.click(screen.getByRole('link', { name: 'Skip to content' }));
    expect((await field('Text of the note')).value).toBe('mine');
    expect(document.activeElement).toBe(screen.getByRole('main'));
    const moved = () =>
      new Promise((done) => window.addEventListener('popstate', done, { once: true }));
    let there = moved();
    window.location.hash = '#by-hand';
    await there;
    expect((await field('Text of the note')).value).toBe('mine');
    there = moved();
    window.history.back();
    await there;
    expect((await field('Text of the note')).value).toBe('mine');
    expect(screen.queryByRole('dialog')).toBeNull();
    window.history.back();
    await question(/^Your text is not saved/);
  });

  test('kept: a save whose answer was lost is looked for before anything is said', async () => {
    const { file, user } = await editing('one');
    lostAnswer(file.id, 'mine', false);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await screen.findByText('Saved as version 2.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(page()).not.toContain('Not saved yet.');
  });

  test('kept: while it is not known whether a save arrived, nobody says that it is lost', async () => {
    const { file, user } = await editing('one');
    lostAnswer(file.id, 'mine', true);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await screen.findByRole('alert');
    expect(page()).not.toContain('Not saved yet.');
    // The old text again: the server may hold the other one, so this is a change too.
    await write('Text of the note', 'one');
    expect(await button('Save')).toHaveProperty('disabled', false);
    await user.click(screen.getByRole('link', { name: 'Security' }));
    let dialog = await question(/^It is not known whether your text was saved/);
    await user.click(dialog.getByRole('button', { name: 'Stay' }));
    await click(user, 'Drop my change');
    dialog = await question(/^It is not known whether your text was saved/);
    await user.click(dialog.getByRole('button', { name: 'Leave' }));
    // Nothing can be read, so nothing is called the newest text.
    await screen.findByRole('alert');
    expect(screen.queryByText('one')).toBeNull();
    store.fine();
    await click(user, 'Load it again');
    await screen.findByText('mine');
    await button('Edit');
  });

  test('kept: another place of the history does not show an old text as the newest', async () => {
    const a = store.add('a.md', 'one');
    const b = store.add('b.md', 'other');
    store.kept(a.id).out = [{ ...link, name: 'b', file: b }];
    store.kept(b.id).out = [{ ...link, name: 'a', file: a }];
    const user = await opened('/safe/notes', 'a.md');
    await click(user, 'Open b.md');
    await title('b.md');
    await click(user, 'Open a.md');
    await title('a.md');
    await click(user, 'Edit');
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await screen.findByText('Saved as version 2.');
    await click(user, 'Stop editing');
    window.history.back();
    await title('b.md');
    // Somebody else goes on with it.
    store.save(a.id, 'theirs');
    window.history.back();
    await title('a.md');
    await screen.findByText('theirs');
    expect(screen.queryByText('one')).toBeNull();
    // A file that went away is not shown as if it were there.
    window.history.forward();
    await title('b.md');
    store.trash(a.id);
    window.history.back();
    await title('a.md');
    await screen.findByRole('alert');
    expect(page()).not.toContain('theirs');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  test('kept: nothing can be typed that a new note on its way would leave behind', async () => {
    const { file, user } = await editing('one');
    store.trash(file.id);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await click(user, 'Save as a new note');
    await write('Name', 'a 2');
    expect((await field('Text of the note')).readOnly).toBe(false);
    const wait = later();
    store.fault(/^PUT/, async () => {
      await wait.then();
      return refusal(503, 'store_unavailable');
    });
    await click(user, 'Make the note');
    const text = await field('Text of the note');
    expect(text.readOnly).toBe(true);
    await user.type(text, ' more');
    expect(text.value).toBe('mine');
    wait.come();
    await waitFor(() => expect(text.readOnly).toBe(false));
    await user.type(text, ' more');
    store.fine();
    await click(user, 'Make the note');
    await title('a 2.md');
    expect(store.textOf('fil_000002')).toBe('mine more');
  });

  test('kept: a new note that comes late does not take the person away', async () => {
    store.add('b.md', 'other');
    const wait = later();
    const user = await open('/safe/notes');
    store.fault(/^PUT/, wait.then);
    await click(user, 'New note');
    await write('Name', 'late');
    await click(user, 'Make the note');
    await click(user, 'Open b.md');
    await click(user, 'Edit');
    await write('Text of the note', 'mine');
    wait.come();
    await waitFor(() => expect(store.file('fil_000002')).toBeTruthy());
    await user.click(await field('Text of the note'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await field('Text of the note')).value).toBe('mine');
  });

  test('a note that is being made cannot be called off, and says that it is being made', async () => {
    const wait = later();
    const user = await open('/safe/notes');
    store.fault(/^PUT/, wait.then);
    await click(user, 'New note');
    await write('Name', 'slow');
    expect((await button('Cancel')).hasAttribute('disabled')).toBe(false);
    expect(page()).not.toContain('The note is being made.');
    await click(user, 'Make the note');
    await screen.findByText('The note is being made.');
    expect((await button('Cancel')).hasAttribute('disabled')).toBe(true);
    await user.click(await button('Cancel'));
    await field('Name');
    wait.come();
    await title('slow.md');
  });

  /** A save is on its way, and the person stops editing; says how often the file was asked for. */
  async function leftWhileSaving() {
    const { file, user } = await editing('one');
    const wait = later();
    store.fault(/commits/, wait.then);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await waitFor(() => expect(store.asked.some((ask) => ask.url.includes('commits'))).toBe(true));
    await click(user, 'Drop my change');
    return { file, user, wait };
  }
  const listed = () => store.asked.filter((ask) => ask.url.includes('prefix=a.md')).length;

  test('leaving while a save is on its way asks, in the words of a save that is open', async () => {
    const { user, wait } = await leftWhileSaving();
    const dialog = await question(/^It is not known whether your text was saved\./);
    await user.click(dialog.getByRole('button', { name: 'Stay' }));
    expect((await field('Text of the note')).value).toBe('mine');
    wait.come();
    await screen.findByText('Saved as version 2.');
  });

  test('after leaving while a save is on its way the file is read again', async () => {
    const { user, wait } = await leftWhileSaving();
    const dialog = await question(/may be lost/);
    const before = listed();
    await user.click(dialog.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(listed()).toBe(before + 1));
    wait.come();
    await waitFor(() => expect(store.file('fil_000001')!.version).toBe(2));
  });

  /** An answer about a file that the test writes itself, and gives when it says so. */
  const heldAnswer = (made: () => Answer, every = false) => {
    const wait = later();
    let held = false;
    let given = false;
    store.fault(/^GET [^ ]*prefix=a/, async () => {
      if (held && !every) return undefined;
      held = true;
      await wait.then();
      given = true;
      return made();
    });
    return {
      asked: () => waitFor(() => expect(held).toBe(true)),
      /** Gives the answer, and the page the time to take it. */
      come: async () => {
        wait.come();
        await waitFor(() => expect(given).toBe(true));
        await new Promise((resolve) => setTimeout(resolve, 100));
      },
    };
  };
  const listOf = (file: object) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ files: [file], next_after: null }),
  });

  /** The save lands and the page takes it; then the older answer comes. */
  async function savedBeforeTheAnswer(
    save: { come: () => void },
    late: { come: () => Promise<void> },
  ) {
    save.come();
    await waitFor(() => expect(store.file('fil_000001')!.version).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await late.come();
    await screen.findByText('mine');
    expect(screen.queryByText('one')).toBeNull();
    expect(screen.getByText('Version').nextElementSibling!.textContent).toBe('2');
  }

  test('an answer asked before a save landed does not bring the old version back', async () => {
    const { file, user, wait } = await leftWhileSaving();
    const late = heldAnswer(() => listOf(file));
    const dialog = await question(/may be lost/);
    await user.click(dialog.getByRole('button', { name: 'Leave' }));
    await late.asked();
    await savedBeforeTheAnswer(wait, late);
  });

  test('a save that lands on a page that was left is not covered by an older answer', async () => {
    const { file, user } = await editing('one');
    const save = later();
    store.fault(/commits/, save.then);
    await write('Text of the note', 'mine');
    await click(user, 'Save');
    await waitFor(() => expect(store.asked.some((ask) => ask.url.includes('commits'))).toBe(true));
    await click(user, 'Notes');
    const dialog = await question(/may be lost/);
    await user.click(dialog.getByRole('button', { name: 'Leave' }));
    await title('Notes');
    const late = heldAnswer(() => listOf(file), true);
    window.history.back();
    await late.asked();
    await savedBeforeTheAnswer(save, late);
  });

  test('an answer that comes after the page was left changes nothing', async () => {
    const file = store.add('a.md', 'one');
    const user = await open('/safe/notes');
    // Every question of this page is held: the tests run its first effects twice.
    const late = heldAnswer(() => listOf({ ...file, path: 'moved.md' }), true);
    await click(user, 'Open a.md');
    await late.asked();
    await click(user, 'Notes');
    await title('Notes');
    await late.come();
    // The page of the file is asked for again; until then it has the name it had when it was left.
    store.fault(/^GET [^ ]*prefix=/, later().then);
    window.history.back();
    await screen.findByText('Loading', { selector: 'p' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('a.md');
  });

  test.each<[string, (old: object) => Answer]>([
    ['with the file as it was', listOf],
    ['with a failure', () => refusal(503, 'store_unavailable')],
  ])(
    'only the newest question about a file counts, also when an older one ends %s',
    async (_, made) => {
      const { id } = store.add('a.md', 'zero');
      store.save(id, 'one');
      const file = store.file(id)!;
      const user = await opened('/safe/notes', 'a.md');
      await screen.findByText('one');
      await click(user, 'Show the versions');
      await button('Make version 1 the newest');
      store.save(id, 'three');
      await click(user, 'Make version 1 the newest');
      const late = heldAnswer(() => made(file));
      await click(user, 'Load it again');
      await late.asked();
      await click(user, 'Load it again');
      await screen.findByText('three');
      const alerts = () => screen.queryAllByRole('alert').map((one) => one.textContent);
      const said = alerts();
      await late.come();
      expect(screen.queryByText('one')).toBeNull();
      screen.getByText('three');
      expect(alerts()).toEqual(said);
    },
  );

  test('without a change nothing asks', async () => {
    const { user } = await editing('one');
    await write('Text of the note', 'mine');
    await write('Text of the note', 'one');
    await user.click(screen.getByRole('link', { name: 'Security' }));
    await title('Security');
  });

  test('kept: a session that ends does not take the text away', async () => {
    const { user } = await editing('one');
    await write('Text of the note', 'mine');
    app.server.use(
      http.post(at('/heimdall/token'), () =>
        HttpResponse.json({ error: 'invalid_grant' }, { status: 400 }),
      ),
    );
    store.fault(/commits/, () => refusal(401, 'invalid_token'));
    await click(user, 'Save');
    await screen.findByText('You are signed out, and your text is not saved');
    expect((await field('Text of the note')).value).toBe('mine');
    expect(app.went).toEqual([]);
    expect(outside()).not.toContain('mine');
    await accessible();
    await click(user, 'Sign in');
    const dialog = await question(/^Your text is not saved/);
    expect(app.went).toEqual([]);
    await user.click(dialog.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(app.went).toHaveLength(1));
    expect(app.went[0]).toContain('/heimdall/authorize');
    expect(app.went[0]).not.toMatch(/mine|a\.md/);
  });

  test('signing out asks too', async () => {
    const { user } = await editing('one');
    await write('Text of the note', 'mine');
    await click(user, 'My account');
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Leave this page?' }));
    await user.click(dialog.getByRole('button', { name: 'Stay' }));
    expect((await field('Text of the note')).value).toBe('mine');
    expect(app.went).toEqual([]);
  });

  test('links to and from a note, each said as what it is', async () => {
    const file = store.add('a.md', '[[b]] [[c]]');
    const target = store.add('work/b.md', 'other text');
    const from = store.add('from.md');
    const one = { how: 'link' as const, file: null, heading: '', broken: false, hidden: false };
    store.kept(file.id).out = [
      { ...one, name: 'b', file: target },
      { ...one, name: 'nobody' },
      { ...one, name: 'binned', file: { ...target, id: 'fil_9', path: 'c.md' }, broken: true },
      { ...one, name: 'purged', broken: true },
      { ...one, name: '', hidden: true },
      { ...one, name: 'far', file: { ...target, id: 'fil_8', path: 'far.md' }, space: 'spc_1' },
    ];
    store.kept(file.id).into = [from, from];
    const user = await opened('/safe/notes', 'a.md');
    const out = await screen.findByRole('list', { name: 'Links in this note' });
    expect([...out.children].map((item) => item.textContent)).toEqual([
      'work/b.md',
      'nobodyNo file has this name yet',
      'binnedIn the trash',
      'purgedDeleted',
      'A file you may not see',
      'far.mdIn a space you share, not opened here',
    ]);
    const into = await screen.findByRole('list', { name: 'Notes that link here' });
    expect(within(into).getAllByRole('button')).toHaveLength(1);
    await accessible();
    await user.click(within(out).getByRole('button', { name: 'Open work/b.md' }));
    expect(document.activeElement).toBe(await title('work/b.md'));
    await screen.findByText('other text');
    window.history.back();
    await title('a.md');
  });
});

describe('a file', () => {
  test('its bytes are saved, never opened, under a harmless name', async () => {
    store.add('work/bill\u202Efdp.html', '<script>alert(1)</script>');
    const user = await opened('/safe/files', 'work/bill[U+202E]fdp.html');
    await click(user, 'Download');
    await screen.findByText('The file was given to the browser to save.');
    await waitFor(() =>
      expect(saved).toEqual([
        {
          name: 'billfdp.html',
          type: 'application/octet-stream',
          text: '<script>alert(1)</script>',
        },
      ]),
    );
    expect(page()).toContain('This kind of file is not shown here.');
    for (const one of store.asked) expect(one.url).not.toMatch(/token|Bearer|access/);
    expect(store.sent(/fil_/)[0]!.headers['authorization']).toMatch(/^Bearer /);
  });

  test('Delete_Undo', async () => {
    const file = store.add('a.md');
    const user = await opened('/safe/notes', 'a.md');
    await click(user, 'Move to the trash');
    await screen.findByText('The file is in the trash.');
    expect(document.activeElement).toBe(await title('Notes'));
    expect(store.sent(/^DELETE/)[0]!.headers['odin-base']).toBe('1');
    expect(store.sent(/^DELETE/)[0]!.url).not.toContain('purge');
    expect(screen.queryByRole('button', { name: 'Open a.md' })).toBeNull();
    await accessible();
    await click(user, 'Undo');
    await screen.findByText('The file is back.');
    await button('Open a.md');
    expect(store.file(file.id)!.deleted_at).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

    // The same act later is a new one, not a repeat of the first.
    await click(user, 'Open a.md');
    await click(user, 'Move to the trash');
    await screen.findByText('The file is in the trash.');
    await waitFor(() => expect(store.file(file.id)!.deleted_at).not.toBeNull());
  });

  test('an undo that is refused says why', async () => {
    store.add('a.md');
    const user = await opened('/safe/notes', 'a.md');
    await click(user, 'Move to the trash');
    await screen.findByText('The file is in the trash.');
    store.add('a.md');
    await click(user, 'Undo');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'There is a file with this name already.',
    );
    expect(screen.queryByText('The file is back.')).toBeNull();
  });

  test('the trash: taken back by a press, deleted for good only after a question', async () => {
    const kept = store.add('keep.md', 'kept text');
    const gone = store.add('gone.txt', 'x');
    store.trash(kept.id);
    store.trash(gone.id);
    const user = await opened('/safe/trash', 'keep.md');
    await screen.findByText(/^This file is in the trash since/);
    await screen.findByText('kept text');
    for (const name of ['Edit', 'Rename or move', 'Move to the trash']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    await accessible();
    await click(user, 'Take it back');
    await screen.findByText('The file is back.');
    expect(store.file(kept.id)!.deleted_at).toBeNull();

    await click(user, 'Open gone.txt');
    await click(user, 'Delete for good');
    const dialog = within(await screen.findByRole('dialog', { name: /gone\.txt/ }));
    expect(dialog.getByText(/^This cannot be undone\./)).toBeTruthy();
    await accessible();
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(store.sent(/^DELETE/)).toEqual([]);
    await click(user, 'Delete for good');
    const again = within(await screen.findByRole('dialog'));
    await user.click(again.getByRole('button', { name: 'Delete for good' }));
    await screen.findByText('The file is deleted for good.');
    expect(store.file(gone.id)).toBeUndefined();
    expect(store.sent(/^DELETE/)[0]!.url).toContain('?purge=true');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
  });

  test('a new name', async () => {
    const file = store.add('a.md');
    store.add('b.md');
    const user = await opened('/safe/notes', 'a.md');
    await click(user, 'Rename or move');
    expect((await field('Name')).value).toBe('a.md');
    await write('Name', 'b.md');
    await click(user, 'Save the name');
    expect((await screen.findByRole('alert')).textContent).toContain('with this name already');
    await write('Name', 'work/c.md');
    await click(user, 'Save the name');
    await title('work/c.md');
    await screen.findByText('The name was saved.');
    expect(store.file(file.id)!.path).toBe('work/c.md');
    const move = store.sent(/^POST .*move/).at(-1)!;
    expect(JSON.parse(new TextDecoder().decode(move.body))).toEqual({ path: 'work/c.md', base: 1 });
    expect(document.activeElement).toBe(await title('work/c.md'));
  });

  test('a file that changed elsewhere: nothing is done, and it can be loaded again', async () => {
    const file = store.add('a.txt', 'one');
    const user = await opened('/safe/files', 'a.txt');
    await screen.findByText('one');
    store.save(file.id, 'two');
    await click(user, 'Move to the trash');
    expect((await screen.findByRole('alert')).textContent).toContain('so nothing was done');
    expect(store.file(file.id)!.deleted_at).toBeNull();
    await click(user, 'Load it again');
    await screen.findByText('two');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a download that is shorter than the file is not saved', async () => {
    store.add('a.bin', 'whole');
    const user = await opened('/safe/files', 'a.bin');
    store.fault(/version=1/, () => ({ status: 200, body: 'who' }));
    await click(user, 'Download');
    expect((await screen.findByRole('alert')).textContent).toContain('nothing was saved');
    expect(saved).toEqual([]);
  });

  test('versions: an older one is downloaded, or made the newest', async () => {
    const file = store.add('a.txt', 'first');
    store.save(file.id, 'second');
    const user = await opened('/safe/files', 'a.txt');
    await click(user, 'Show the versions');
    const list = await screen.findByRole('list', { name: 'Versions' });
    expect(list.children).toHaveLength(2);
    expect(within(list).queryByRole('button', { name: 'Make version 2 the newest' })).toBeNull();
    await accessible();
    await user.click(within(list).getByRole('button', { name: 'Download version 1' }));
    await waitFor(() => expect(saved.map((one) => one.text)).toEqual(['first']));
    await click(user, 'Make version 1 the newest');
    await screen.findByText('Version 1 is the newest again, as version 3.');
    await screen.findByText('first');
    expect(store.textOf(file.id)).toBe('first');
  });
});

describe('an upload', () => {
  const choose = async (user: User, name: string, body: string) => {
    await click(user, 'Upload a file');
    await user.upload(await screen.findByLabelText('File'), new File([body], name));
  };

  test('goes into the open folder by a press, under the name that is shown', async () => {
    store.add('work/a.txt');
    const user = await open('/safe/files');
    await click(user, 'Open the folder work/');
    await choose(user, 'cafe\u0301 #1.pdf', 'body');
    // One spelling of a letter, not two that look the same.
    expect((await field('Name')).value).toBe('work/café #1.pdf');
    expect(store.sent(/^PUT/)).toEqual([]);
    await accessible();
    await click(user, 'Upload');
    await screen.findByText('The file was uploaded.');
    await button('Open work/café #1.pdf');
    const [put] = store.sent(/^PUT/);
    expect(put!.url).toBe(`${FILES}/path%3A${encodeURIComponent('work/café #1.pdf')}`);
    expect(put!.headers['odin-base']).toBe('0');
    expect(new TextDecoder().decode(put!.body)).toBe('body');
  });

  test('a name that is taken is never written over without a press that says so', async () => {
    const file = store.add('a.txt', 'theirs');
    const user = await open('/safe/files');
    await choose(user, 'a.txt', 'mine');
    await click(user, 'Upload');
    await screen.findByText(/There is a file with this name already\. Give another name/);
    expect(store.textOf(file.id)).toBe('theirs');
    await click(user, 'Save as its new version');
    await screen.findByText('The file was uploaded.');
    expect(store.textOf(file.id)).toBe('mine');
    expect(store.file(file.id)!.version).toBe(2);
  });

  test('over a file with references of an application nothing is written', async () => {
    const file = store.add('a.md', 'theirs');
    store.kept(file.id).out = [
      { how: 'stated', file: null, name: '', heading: '', broken: false, hidden: true },
    ];
    const user = await open('/safe/files');
    await choose(user, 'a.md', 'mine');
    await click(user, 'Upload');
    await click(user, 'Save as its new version');
    await screen.findByText(/an application has attached references to it/);
    expect(screen.queryByRole('button', { name: 'Save as its new version' })).toBeNull();
    expect(store.textOf(file.id)).toBe('theirs');
  });

  test('Upload_RefusedSize: before it is sent, and by the server', async () => {
    store.add('a.txt', 'x');
    store.room(3);
    const user = await open('/safe/files');
    await choose(user, 'b.txt', 'four');
    await screen.findByText(/larger than the room you have left, 3 bytes/);
    expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    store.fault(/^PUT/, () => refusal(413, 'file_too_large'));
    await user.upload(await screen.findByLabelText('File'), new File(['abc'], 'b.txt'));
    await click(user, 'Upload');
    expect((await screen.findByRole('alert')).textContent).toContain('larger than one file may be');
    expect(screen.queryByText('The file was uploaded.')).toBeNull();
  });

  test('leaving before the end asks', async () => {
    const wait = later();
    store.fault(/^PUT/, wait.then);
    const user = await open('/safe/files');
    await choose(user, 'a.txt', 'x');
    await click(user, 'Upload');
    await screen.findByText('Uploading. Stay on this page until it is done.');
    await user.click(screen.getByRole('link', { name: 'Security' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/^The upload is not finished\./)).toBeTruthy();
    await user.click(dialog.getByRole('button', { name: 'Stay' }));
    wait.come();
    await screen.findByText('The file was uploaded.');
  });
});

test.each(['nl', 'de'])('the pages in %s hold no word of English and no bare key', async (code) => {
  app.setBrowser([code]);
  store.add('a.md', 'x');
  store.trash(store.add('b.md').id);
  const english = /safe\.|\b(Files|Trash|notes|Save|Edit|Version \d|changed|the)\b/;
  const user = await open('/safe');
  await screen.findByText(/1 GB/);
  expect(page()).not.toMatch(english);
  await open('/safe/trash');
  await screen.findByText('b.md');
  expect(page()).not.toMatch(english);
  await open('/safe/files');
  await user.click(await screen.findByText('a.md'));
  await screen.findByText('x');
  expect(page()).not.toMatch(english);
});

test('Cancel asks before a typed name is thrown away, on the page', async () => {
  const user = await open('/safe/notes');
  await click(user, 'New note');
  const name = await field('Name');
  await user.type(name, 'plans');
  await click(user, 'Cancel');
  const asked = await screen.findByRole('dialog');
  await user.click(within(asked).getByRole('button', { name: 'Stay' }));
  expect((await field('Name')).value).toBe('plans');
});
