// A picture of every view, light and dark, wide and on a phone, to compare the look before a change
// with the look after it. It is no test of the suite: without PICTURES, the folder for the pictures,
// it does nothing. The names begin with the number of the view in views.ts.
//   npm run build && PICTURES=/some/folder npx playwright test app/e2e/pictures.spec.ts
// Everything is invented, and the clock stands still, so that two runs can be laid side by side.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { answer as template } from '../../scripts/build-mail.mjs';
import { answerOf, brands, markAt, type TestBrand } from './brands';
import { serve } from './serve';
import { dialogOf, signinOf, statesOf, sizes, stage, views, type View } from './views';

const folder = process.env['PICTURES'];
test.skip(!folder, 'PICTURES names no folder');
test.describe.configure({ mode: 'parallel' });
test.use({ timezoneId: 'Europe/Amsterdam', locale: 'en-GB' });
// The machine may be busy. The limits only end what hangs.
test.setTimeout(600_000);

let pages: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => {
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  pages = await serve();
});
test.afterAll(() => pages?.stop());

/** The pages of one view, in both themes and at both widths. */
async function take(page: Page, view: View, brand: TestBrand) {
  const to = `${view.no}-${view.name}`;
  const open = await stage(page, pages.origin, view, brand);
  const missing: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    for (const [device, width, height] of sizes) {
      if (view.once && view.once !== device) continue;
      try {
        await open(theme, width, height);
      } catch (error) {
        // One look that cannot be reached does not take the others away.
        missing.push(`${theme} ${device}: ${String(error).split('\n')[0]}`);
        continue;
      }
      await page.screenshot({
        path: join(folder!, `${to}-${theme}-${device}.png`),
        // A dialog lies over the window, and not over the rest of a long page.
        fullPage: !view.name.endsWith('dialog'),
        animations: 'disabled',
      });
    }
  }
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  appendFileSync(
    join(folder!, 'taken.jsonl'),
    `${JSON.stringify({ no: view.no, name: view.name, brand: brand.name, path: view.path, missing })}\n`,
  );
  expect(missing).toEqual([]);
}

for (const view of views) {
  test(`${view.no} ${view.name} @pictures`, ({ page }) => take(page, view, brands[0]));
}
for (const brand of brands) {
  test(`D01 signin of ${brand.name} @pictures`, ({ page }) => take(page, signinOf(brand), brand));
  const dialog = dialogOf(brand);
  test(`${dialog.no} ${dialog.name} @pictures`, ({ page }) => take(page, dialog, brand));
  if (brand === brands[0]) continue;
  for (const view of statesOf(brand)) {
    test(`D01 ${view.name} @pictures`, ({ page }) => take(page, view, brand));
  }
}

/** The mails as a mail program shows them, filled with the sample. One of them without its picture. */
test('the mails @pictures', async ({ page }) => {
  const sample: Record<string, Record<string, string>> = JSON.parse(
    readFileSync('mail/sample.json', 'utf8'),
  );
  const all = Object.keys(sample).map((name) => [name, brands[0], 640, 'desktop'] as const);
  // One on a phone, in the pale colour of another brand.
  for (const [name, brand, width, device] of [
    ...all,
    ['invite_user', brands[2], 360, 'phone'] as const,
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const mark = (path: string) =>
        name === 'reset_password'
          ? ''
          : `data:image/svg+xml;base64,${Buffer.from(markAt(path) ?? '').toString('base64')}`;
      const filled: Record<string, string> = {
        ...{ ...sample[name], brand_name: brand.name, brand_color: brand.color },
        brand_logo_url: mark(answerOf(brand).logo_url),
        brand_logo_dark_url: mark(answerOf(brand).logo_dark_url),
      };
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width, height: 560 });
      await page.setContent(
        template('mail', 'en', name).html.replace(
          /\{\{(\w+)\}\}/g,
          (_, one: string) => filled[one] ?? '',
        ),
      );
      await page.screenshot({ path: join(folder!, `mail-${name}-${theme}-${device}.png`) });
    }
  }
});
