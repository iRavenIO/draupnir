// The pictures of the portal for the documentation of the site, light and dark. Everything on them is
// invented, and the clock stands still. It is no test of the suite: without DOC_PICTURES, the folder for
// the pictures, it does nothing.
//   npm run build && DOC_PICTURES=/some/folder npx playwright test app/e2e/docs.spec.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { test } from '@playwright/test';

import { brands } from './brands';
import { serve } from './serve';
import { stage, views } from './views';

const folder = process.env['DOC_PICTURES'];
const shown = [
  'signin',
  'second',
  'consent',
  'home',
  'security',
  'usage',
  'access',
  'keys',
  'notes',
  'files',
];

test.skip(!folder, 'DOC_PICTURES names no folder');
test.use({ timezoneId: 'Europe/Amsterdam', locale: 'en-GB', deviceScaleFactor: 1.5 });
test.setTimeout(600_000);

let pages: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => {
  if (!folder) return;
  // The program that serves the pages is built first, which takes long on a busy machine.
  test.setTimeout(600_000);
  mkdirSync(folder, { recursive: true });
  pages = await serve();
});
test.afterAll(() => pages?.stop());

for (const name of shown) {
  test(`${name} @pictures`, async ({ page }) => {
    const view = views.find((one) => one.name === name);
    if (!view) throw new Error(`there is no view ${name}`);
    const open = await stage(page, pages.origin, { ...view, product: 'Northwind' }, brands[0]);
    if (name === 'signin') {
      await page.route('**/heimdall/v1/signin/transaction/made-up', (route) =>
        route.fulfill({
          json: {
            transaction: 'made-up',
            mode: 'oidc',
            state: 'first_factor',
            ways: {
              password: true,
              email_code: false,
              passkey: true,
              providers: [{ id: 'idp_1', name: 'Apple', kind: 'apple' }],
            },
            client: { id: 'cli_shop', name: 'Shop', redirect_host: 'shop.example.org' },
            registration: 'open',
            scopes: [],
          },
        }),
      );
    }
    for (const theme of ['light', 'dark'] as const) {
      await open(theme, 900, 760);
      await page.screenshot({
        path: join(folder!, `portal-${name}-${theme}.png`),
        animations: 'disabled',
      });
    }
  });
}
