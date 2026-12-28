// The safe in a real browser: the part that is loaded later, the bytes as they go over the network,
// the question before a tab is closed, contrast, and narrow and wide screens. The answers are made up
// (app/src/mocks/muninn.ts); no running service is asked.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { expect, test, type Page } from '@playwright/test';

import { muninn, refusal } from '../src/mocks/muninn';
import { serve, withoutBarRoom } from './serve';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = `${part({ alg: 'ES256' })}.${part({ sub: 'usr_1' })}.sig`;
const answers: Record<string, unknown> = {
  '/odin/v1/install': { state: 'installed', version: '1.0.0' },
  '/odin/v1/brand': { name: 'Made up', logo_url: '' },
  '/odin/v1/portal': {},
  '/heimdall/v1/me': { email: 'ada@example.test', display_name: 'Ada' },
  '/heimdall/v1/me/passkeys': { passkeys: [] },
  '/heimdall/v1/me/identities': { identities: [] },
  '/heimdall/v1/me/sessions': { sessions: [] },
  '/heimdall/token': {
    ...{ access_token: token, token_type: 'Bearer', expires_in: 600 },
    ...{ refresh_token: 'refresh-1', id_token: token },
  },
};

let pages: Awaited<ReturnType<typeof serve>>;
let front: Server;
let origin = '';
let store: ReturnType<typeof muninn>;
let breaks = false;

test.beforeAll(async () => {
  pages = await serve();
  // One origin for the pages and the answers, as the gateway makes it.
  front = createServer((ask, reply) => {
    const parts: Buffer[] = [];
    ask.on('data', (bytes: Buffer) => parts.push(bytes));
    ask.on('end', () => {
      void (async () => {
        const url = ask.url ?? '/';
        const known = answers[url.split('?')[0]!];
        if (known) {
          reply.writeHead(200, { 'content-type': 'application/json' });
          return reply.end(JSON.stringify(known));
        }
        if (breaks && url.endsWith('/export')) {
          reply.writeHead(200, { 'content-type': 'application/gzip' });
          return reply.write('half', () => ask.socket.destroy());
        }
        if (url.startsWith('/muninn/')) {
          const headers = Object.fromEntries(
            Object.entries(ask.headers).map(([name, value]) => [name, String(value)]),
          );
          const body = new Uint8Array(Buffer.concat(parts));
          const answer = await store.answer({ method: ask.method ?? '', url, headers, body });
          return reply.writeHead(answer.status, answer.headers).end(answer.body);
        }
        const page = await fetch(pages.origin + url);
        // The bytes are unpacked here, and the server below says itself how they are sent.
        const own = /^(content-(enc|len)|transf|conn)/;
        const headers = [...page.headers].filter(([name]) => !own.test(name));
        reply.writeHead(page.status, Object.fromEntries(headers));
        return reply.end(Buffer.from(await page.arrayBuffer()));
      })();
    });
  });
  await new Promise<void>((resolve) => front.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(front.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  front?.close();
  front?.closeAllConnections();
  pages?.stop();
});

let faults: string[];
test.beforeEach(async ({ page }) => {
  await withoutBarRoom(page);
  store = muninn();
  faults = [];
  page.on('pageerror', (error) => faults.push(error.message));
  page.on('request', (request) => {
    const { protocol, origin: to } = new URL(request.url());
    if (to !== origin && protocol !== 'blob:') faults.push(request.url());
  });
  await page.exposeFunction('broke', (what: string) => faults.push(what));
  await page.addInitScript(() => {
    window.sessionStorage.setItem('odin.portal.refresh', 'refresh-0');
    document.addEventListener('securitypolicyviolation', (event) => {
      const { broke } = window as unknown as { broke: (what: string) => void };
      broke(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
});
test.afterEach(() => expect(faults).toEqual([]));

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const long = `work/${'a'.repeat(120)}/${'b'.repeat(120)}.md`;

test('a note is made, written, saved and saved again over the network', async ({ page }) => {
  await page.goto(`${origin}/safe/notes`);
  await press(page, 'New note');
  await page.getByLabel('Name').fill('work/a?b #1 %2f سلام');
  await press(page, 'Make the note');
  const text = page.getByLabel('Text of the note');
  await expect(text).toBeFocused();
  await text.fill('# Head\nسلام');
  await press(page, 'Save');
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  const path = 'work/a?b #1 %2f سلام.md';
  // The bytes of the address as they arrived: one part, its slashes and signs encoded.
  expect(store.sent(/^PUT/)[0]!.url).toBe(
    `/muninn/v1/spaces/me/files/path%3A${encodeURIComponent(path)}`,
  );
  const [file] = [store.file('fil_000001')!];
  expect(file.path).toBe(path);
  expect(store.textOf(file.id)).toBe('# Head\nسلام');
  expect(new URL(page.url()).pathname).toBe('/safe/notes');

  // Closing the tab with a text that is not saved asks, and staying keeps it.
  await text.fill('not saved');
  // The page listens for the closing a moment after the text is typed, and no person closes it that fast.
  await page.waitForFunction(
    () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  );
  const asked = page.waitForEvent('dialog');
  const closing = page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await closing;
  await expect(text).toHaveValue('not saved');
});

test('a file goes up and comes down unchanged', async ({ page }) => {
  await page.goto(`${origin}/safe/files`);
  await press(page, 'Upload a file');
  const bytes = Buffer.from([0, 255, 10, 13, 128]);
  await page
    .getByLabel('File', { exact: true })
    .setInputFiles({ name: 'page.html', mimeType: 'text/html', buffer: bytes });
  await press(page, 'Upload');
  await expect(page.getByText('The file was uploaded.')).toBeVisible();
  await press(page, 'Open page.html');
  const coming = page.waitForEvent('download');
  await press(page, 'Download');
  const download = await coming;
  expect(download.suggestedFilename()).toBe('page.html');
  expect(readFileSync(await download.path())).toEqual(bytes);
  expect(page.context().pages()).toHaveLength(1);
});

test('a copy that breaks off in the middle is not saved', async ({ page }) => {
  let saved = 0;
  page.on('download', () => (saved += 1));
  await page.goto(`${origin}/safe`);
  breaks = true;
  await press(page, 'Download all my files');
  await expect(page.getByText(/The download broke off, and nothing was saved/)).toBeVisible();
  breaks = false;
  expect(saved).toBe(0);
  const coming = page.waitForEvent('download');
  await press(page, 'Download all my files');
  expect((await coming).suggestedFilename()).toBe('my-files.tar.gz');
});

test('the places of the top bar stand clear of each other on a phone, in German too', async ({
  browser,
}) => {
  const page = await browser.newPage({ locale: 'de-DE', viewport: { width: 320, height: 800 } });
  await withoutBarRoom(page);
  await page.addInitScript(() => window.sessionStorage.setItem('odin.portal.refresh', 'r'));
  await page.goto(`${origin}/safe`);
  await expect(page.getByRole('link', { name: 'Meine Dateien' })).toBeVisible();
  const clash = await page.evaluate(() => {
    const all = [...document.querySelectorAll('header a, header button')].map((one) =>
      one.getBoundingClientRect(),
    );
    return all.some((a, n) =>
      all
        .slice(n + 1)
        .some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
    );
  });
  expect(clash).toBe(false);
  await page.close();
});

for (const width of [320, 1280]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`every page of the safe at ${width} px, ${colorScheme}`, async ({ page }) => {
      const look = async (name: string) => {
        const shots = process.env['SHOTS'];
        const path = `${shots}/safe-${name}-${width}-${colorScheme}.png`;
        if (shots) await page.screenshot({ path, fullPage: true });
        await page.evaluate(axe);
        const found = await page.evaluate(async () => {
          const { axe: run } = window as unknown as {
            axe: { run: () => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> };
          };
          const { violations } = await run.run();
          return violations.map((one) => `${one.id}: ${one.nodes[0]?.html}`);
        });
        expect(found, name).toEqual([]);
        const wider = await page.evaluate(() =>
          [...document.querySelectorAll('body *')]
            .filter((one) => one.getBoundingClientRect().right > window.innerWidth + 1)
            .map((one) => one.outerHTML.slice(0, 200)),
        );
        expect(wider, name).toEqual([]);
      };
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const text = '# Plan\n\nA [link](https://a.example) and `code`.\n\n> said\n\n1. one\n2. two';
      const note = store.add(long, text);
      const one = { how: 'link' as const, file: null, heading: '', broken: false, hidden: false };
      store.kept(note.id).out = [
        { ...one, name: 'nobody' },
        { ...one, name: 'other', file: store.add('work/other.md', 'x') },
      ];
      store.kept(note.id).into = [store.file('fil_000002')!];
      store.add('photo.png');
      store.trash(store.add('old.txt', 'old').id);

      await page.goto(`${origin}/safe`);
      await expect(page.getByText('2 notes')).toBeVisible();
      await expect(page.getByText('3 files')).toBeVisible();
      await look('home');

      await page.getByRole('link', { name: 'Files', exact: true }).click();
      await page.getByRole('button', { name: 'Open the folder work/' }).first().click();
      await expect(page.getByRole('heading', { name: /^Files in/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open work/other.md' })).toBeVisible();
      await look('folder');

      await press(page, `Open ${long}`);
      await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible();
      await press(page, 'Show the versions');
      await expect(page.getByRole('list', { name: 'Versions' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Notes that link here' })).toBeVisible();
      await look('note');

      await press(page, 'Edit');
      const field = page.getByLabel('Text of the note');
      await field.fill('mine');
      store.save(note.id, 'theirs');
      await press(page, 'Save');
      await expect(page.getByLabel('The text of version 2')).toHaveValue('theirs');
      await look('clash');

      await page.getByRole('link', { name: 'Security', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await look('leave');
      await press(page, 'Leave');
      await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();

      await page.goto(`${origin}/safe/trash`);
      await press(page, 'Open old.txt');
      await expect(page.getByText('old', { exact: true })).toBeVisible();
      await look('trash');

      store.fault(/./, () => refusal(503, 'store_unavailable'));
      await page.goto(`${origin}/safe/notes`);
      await expect(page.getByRole('alert')).toBeVisible();
      await look('refused');
    });
  }
}
