// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { act } from 'react';

import { start } from './boot/start';

const asked: string[] = [];
const server = setupServer(
  http.all('*', ({ request }) => {
    asked.push(request.url);
    return HttpResponse.error();
  }),
);
const parent = { postMessage: vi.fn() };
let root: Awaited<ReturnType<typeof start>> | undefined;

beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(async () => {
  asked.length = 0;
  parent.postMessage.mockClear();
  window.history.replaceState(null, '', '/_preview/section');
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window);
  vi.spyOn(Storage.prototype, 'getItem');
  vi.spyOn(Storage.prototype, 'setItem');
  const element = document.body.appendChild(document.createElement('div'));
  await act(async () => void (root = await start(element)));
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const column = (name: string) => ({ name, input: 'text', label: { en: name }, in_list: true });
const message = (over: object = {}, section: object = {}) => ({
  type: 'odin:preview-section',
  section: {
    ...{ kind: 'table', title: { en: 'Contacts', de: 'Kontakte' }, can_edit: true },
    source: { file: 'data/main.db', table: 'people' },
    config: { columns: [column('name')] },
    ...section,
  },
  rows: [{ name: 'Sample one' }],
  language: 'en',
  theme: 'dark',
  ...over,
});
const send = (data: unknown, from: object = {}) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data,
        origin: window.location.origin,
        source: parent as unknown as Window,
        ...from,
      }),
    );
  });

test('says that it listens, to its own origin only, and draws what it is told', async () => {
  expect(parent.postMessage).toHaveBeenCalledWith(
    { type: 'odin:preview-ready' },
    window.location.origin,
  );
  await send(message());
  await screen.findByRole('heading', { name: 'Contacts' });
  screen.getByRole('button', { name: 'Sample one' });
  expect(document.documentElement.dataset['theme']).toBe('dark');
  await send(message({ language: 'de' }));
  await screen.findByRole('heading', { name: 'Kontakte' });
});

test.each([
  ['another origin', message(), { origin: 'https://evil.example' }],
  ['another window', message(), { source: window }],
  ['another type', message({ type: 'other' }), {}],
  ['no section', message({ section: 'x' }), {}],
  ['a kind there is not', message({}, { kind: 'script' }), {}],
  ['rows that are no list', message({ rows: 'x' }), {}],
  ['a value that is an object', message({ rows: [{ name: {} }] }), {}],
  ['a language there is not', message({ language: 'xx' }), {}],
  ['a theme there is not', message({ theme: 'red' }), {}],
  ['no object', 'hello', {}],
])('takes nothing of %s', async (_, data, from) => {
  await send(data, from);
  expect(screen.queryByRole('heading')).toBeNull();
});

test.each(['notes', 'files', 'memory', 'table', 'form'])(
  'draws %s, asks nothing, keeps nothing, and writes nothing',
  async (kind) => {
    const rows = [{ name: 'Sample one', path: 'diary/a.md', kind: 'fact', text: 'likes tea' }];
    await send(
      message(
        { rows },
        {
          kind,
          source: { folder: 'diary', file: 'data/main.db', table: 'people' },
          config: { columns: [column('name')], can_add: true, subfolders: false },
        },
      ),
    );
    await screen.findByRole('heading', { name: 'Contacts' });
    const user = userEvent.setup();
    for (const name of [/^(Add|New note|Upload a file|Forget|Save)$/, 'Sample one']) {
      const button = screen.queryAllByRole('button', { name })[0];
      if (button) await user.click(button);
    }
    const save = screen.queryByRole('button', { name: 'Save' });
    if (save) await user.click(save);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toBeDefined());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(asked).toEqual([]);
    // The router reads a key of its own; nothing of the portal or the person is read.
    const read = vi.mocked(Storage.prototype.getItem).mock.calls.map(([key]) => key);
    expect(read.filter((key) => !key.startsWith('remix-router'))).toEqual([]);
    expect(Storage.prototype.setItem).not.toHaveBeenCalled();
  },
);
