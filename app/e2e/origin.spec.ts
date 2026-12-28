// The built pages on the program of the container, with made-up answers of the API: no page asks
// another origin for anything. It needs "npm run build" and Go, no stack.
import { expect, test } from '@playwright/test';

import { serve, withoutBarRoom } from './serve';

let pagesOf: Awaited<ReturnType<typeof serve>>;
let origin = '';

test.beforeAll(async () => {
  pagesOf = await serve();
  origin = pagesOf.origin;
});

test.afterAll(() => pagesOf?.stop());

const brand = { name: 'Made up', logo_url: '' };

const pages: { path: string; state: string; shows: RegExp }[] = [
  { path: '/signin?txn=made-up', state: 'installed', shows: /^Email$/ },
  { path: '/register?txn=made-up', state: 'installed', shows: /^Email$/ },
  { path: '/reset', state: 'installed', shows: /Open the link from the mail again/ },
  // The preview of the safe has no page yet; its address is served all the same.
  { path: '/_preview/general', state: 'installed', shows: /Page not found/ },
];

const transaction = {
  transaction: 'made-up',
  mode: 'oidc',
  state: 'first_factor',
  ways: { password: true, email_code: true, passkey: true, providers: [] },
  client: { id: 'portal', name: 'Portal' },
  registration: 'open',
  scopes: [],
};

for (const { path, state, shows } of pages) {
  test(`${path} asks no other origin`, async ({ page }) => {
    const outside: string[] = [];
    // What the content policy stops is never a request, so the breaks of it are listened for too.
    await page.exposeFunction('broke', (what: string) => outside.push(what));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        const { broke } = window as unknown as { broke: (what: string) => void };
        broke(`${event.violatedDirective} ${event.blockedURI}`);
      });
    });
    const answers: Record<string, unknown> = {
      '/odin/v1/install': { state, steps: [] },
      '/odin/v1/brand': brand,
      '/odin/v1/portal': {},
      '/heimdall/v1/signin/transaction/made-up': transaction,
    };
    await page.context().route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        outside.push(url.href);
        return route.abort();
      }
      if (/^\/(odin|heimdall|muninn|huginn|saga)\//.test(url.pathname)) {
        const answer = answers[url.pathname];
        return answer
          ? route.fulfill({ json: answer })
          : route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'none' } } });
      }
      return route.continue();
    });
    const faults: string[] = [];
    page.on('pageerror', (error) => faults.push(error.message));

    await page.goto(`${origin}${path}`);
    // The page itself is there, so that an empty one cannot pass.
    await expect(page.getByText(shows).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(outside).toEqual([]);
    expect(faults).toEqual([]);
  });
}

const long = 'a'.repeat(63);
for (const width of [320, 1280]) {
  test(`consent at ${width} px shows who asks and where it returns`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await withoutBarRoom(page);
    const answers: Record<string, unknown> = {
      '/odin/v1/install': { state: 'installed', steps: [] },
      '/odin/v1/brand': brand,
      '/odin/v1/portal': {},
      '/heimdall/v1/signin/transaction/made-up': {
        ...transaction,
        state: 'consent',
        client: {
          id: 'cli_app',
          name: 'accounts.bank.example',
          redirect_host: `${long}.${long}.example.test:8443`,
        },
        scopes: ['openid', 'email', 'huginn.call', 'muninn.user', 'muninn.other'],
      },
    };
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!/^\/(odin|heimdall|muninn|huginn|saga)\//.test(url.pathname)) return route.continue();
      const answer = answers[url.pathname];
      return answer
        ? route.fulfill({ json: answer })
        : route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'none' } } });
    });
    await page.goto(`${origin}/consent?txn=made-up`);
    await expect(page.getByText('You return to')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Allow' })).toBeEnabled();
    const shots = process.env['SHOTS'];
    if (shots) await page.screenshot({ path: `${shots}/consent-${width}.png`, fullPage: true });
    // The long host is wrapped, not pushed out of the window.
    const wider = await page.evaluate(
      () =>
        [...document.querySelectorAll('body *')].filter(
          (one) => one.getBoundingClientRect().right > window.innerWidth + 1,
        ).length,
    );
    expect(wider).toBe(0);
  });
}
