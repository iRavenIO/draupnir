// The preview of a section in a real browser: the holder is another document than the frame. The
// built pages on the program of the container; it needs "npm run build" and Go, no stack.
import { expect, test, type Page } from '@playwright/test';

import { serve } from './serve';

let pagesOf: Awaited<ReturnType<typeof serve>>;
let origin = '';
const other = 'http://other.test';

test.beforeAll(async () => {
  pagesOf = await serve();
  origin = pagesOf.origin;
});

test.afterAll(() => pagesOf?.stop());

const message = {
  type: 'odin:preview-section',
  section: {
    kind: 'table',
    title: { en: 'Contacts' },
    can_edit: true,
    source: { file: 'data/main.db', table: 'people' },
    config: { columns: [{ name: 'name', input: 'text', label: { en: 'Name' }, in_list: true }] },
  },
  rows: [{ name: 'Sample one' }],
  language: 'en',
  theme: 'light',
};

/** A page that sends the section, on every "ready" and also without one, and notes what it hears. */
const script = (target: string) => `
  const heard = [];
  let preview;
  const tell = () => preview.postMessage(${JSON.stringify(message)}, '*');
  addEventListener('message', (event) => {
    heard.push(event.data.type);
    tell();
  });
  ${target}
  setInterval(tell, 200);
`;
const framing = `<iframe src="ORIGIN/_preview/section" width="800" height="600"></iframe>
  <script>${script("preview = document.querySelector('iframe').contentWindow;")}</script>`;
const opening = `<button>open</button><script>${script(
  "document.querySelector('button').onclick = () => (preview = open('ORIGIN/_preview/section'));",
)}</script>`;

async function hold(page: Page, at: string, body: string) {
  await page.route(`${at}/holder.html`, (route) =>
    route.fulfill({ contentType: 'text/html', body: body.replaceAll('ORIGIN', origin) }),
  );
  await page.goto(`${at}/holder.html`);
}

const heard = (page: Page) => page.evaluate('heard');

test('a page of the same origin sees the rows in its frame', async ({ page }) => {
  const api: string[] = [];
  page.on('request', (request) => {
    if (/\/(odin|muninn|huginn)\//.test(request.url())) api.push(request.url());
  });
  await hold(page, origin, framing);
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('button', { name: 'Sample one' })).toBeVisible();
  expect(await heard(page)).toContain('odin:preview-ready');
  expect(api).toEqual([]);
});

test('a page of another origin cannot frame it and hears nothing', async ({ page }) => {
  await hold(page, other, framing);
  await page.waitForTimeout(1500);
  await expect(page.frameLocator('iframe').getByText('Sample one')).toHaveCount(0);
  expect(await heard(page)).toEqual([]);
});

test('a page of another origin that opens it gets nothing', async ({ page }) => {
  await hold(page, other, opening);
  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'open' }).click();
  const popup = await opened;
  await popup.waitForLoadState('networkidle');
  await popup.waitForTimeout(1500);
  await expect(popup.getByText('Sample one')).toHaveCount(0);
  expect(await heard(page)).toEqual([]);
});
