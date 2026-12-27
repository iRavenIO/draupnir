// The pages before signing in, built, in a browser: what only a layout and real colours can tell; and the
// pages of the account, as axe judges them. The colours are computed from what the browser painted, not
// from the tokens. It needs "npm run build" and Go, no stack.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { expect, test, type Locator } from '@playwright/test';

import { answerOf, brands } from './brands';
import { serve } from './serve';
import { signinOf, sizes, stage, views } from './views';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

let pages: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => {
  pages = await serve();
});
test.afterAll(() => pages?.stop());
test.use({ timezoneId: 'Europe/Amsterdam', locale: 'en-GB' });

/** What stands on the card, by the numbers of the design: signing in, and what goes wrong before it. */
const before = views.filter((view) => !view.signedIn);
/** Home and the pages of the account, with their dialogs. */
const account = views.filter((view) => view.signedIn && !view.path.startsWith('/safe'));

/** A colour as the browser painted it. A colour that is seen through is no answer. */
const paint = (
  at: Locator,
  property: 'color' | 'backgroundColor' | 'outlineColor' | 'borderTopColor',
) =>
  at.evaluate((element, name) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = getComputedStyle(element)[name];
    draw.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = draw.getImageData(0, 0, 1, 1).data;
    if (alpha !== 255) throw new Error(`${name} is seen through`);
    return [red!, green!, blue!];
  }, property);

/** WCAG 2.2: the luminance of a colour, and how far two of them stand apart. */
function luminance(colour: number[]): number {
  const [red, green, blue] = colour.map((one) => {
    const part = one / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}
function contrast(one: number[], other: number[]): number {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
}

for (const theme of ['light', 'dark'] as const) {
  for (const brand of brands) {
    test(`the brand ${brand.name}, ${theme}: name, logo, and colours that are read`, async ({
      page,
    }) => {
      const outside: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).origin !== pages.origin) outside.push(request.url());
      });
      const open = await stage(page, pages.origin, signinOf(brand), brand);
      await open(theme, 390, 800);
      await expect(page).toHaveTitle(new RegExp(brand.name));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Sign in to ${brand.name}`);

      const { logo_url: light, logo_dark_url: dark } = answerOf(brand);
      const logo = page.getByRole('img', { name: brand.name });
      await expect(logo).toHaveCount(1);
      await expect(logo).toHaveAttribute('src', theme === 'light' ? light : dark);
      expect(await logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(
        0,
      );

      const main = page.getByRole('button', { name: 'Continue', exact: true });
      const word = await paint(main, 'color');
      const ground = await paint(main, 'backgroundColor');
      expect(contrast(word, ground), `${word} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      // The button is seen on the card by its ground alone. The first brand has the design's own colour.
      const card = await paint(page.getByRole('main'), 'backgroundColor');
      expect(await paint(main, 'borderTopColor')).toEqual(ground);
      if (brand !== brands[0]) expect(contrast(ground, card)).toBeGreaterThanOrEqual(3);

      // The ring is drawn outside the button, on the card.
      await page.getByLabel('Email').focus();
      await page.keyboard.press('Tab');
      await expect(main).toBeFocused();
      expect(await main.evaluate((one) => getComputedStyle(one).outlineStyle)).toBe('solid');
      const ring = await paint(main, 'outlineColor');
      expect(contrast(ring, card), `${ring} on ${card}`).toBeGreaterThanOrEqual(3);
      expect(outside).toEqual([]);
    });
  }

  for (const view of [...before, ...account]) {
    test(`axe ${view.no} ${view.name}, ${theme}`, async ({ page }) => {
      const open = await stage(page, pages.origin, view, brands[0]);
      for (const [device, width, height] of sizes) {
        await open(theme, width, height);
        await page.evaluate(axe);
        // An open menu or dialog hides the page behind it from a screen reader, so it is judged alone; and a page
        // that loads has no title yet, because the server says which page it becomes.
        const over = '[role=menu], [role$=dialog]';
        const alone = await page.locator(over).first().isVisible();
        const titled = !(await page.getByText('Loading').first().isVisible());
        const found = await page.evaluate(
          async ([where, titled]) => {
            const { axe: run } = window as unknown as { axe: typeof import('axe-core') };
            const { violations } = await run.run(where, {
              rules: { 'page-has-heading-one': { enabled: titled } },
            });
            return violations.map(
              (one) => `${one.id}: ${one.nodes.map((node) => node.html).join(' ')}`,
            );
          },
          [alone ? over : 'html', titled && !alone] as const,
        );
        expect(found, device).toEqual([]);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(wide, device).toBeLessThanOrEqual(0);
      }
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    });
  }

  test(`controls of 44 px on a phone, ${theme}`, async ({ page }) => {
    const open = await stage(page, pages.origin, signinOf(brands[0]), brands[0]);
    await open(theme, 390, 800);
    const controls = page.getByRole('main').locator('input, button, a[class*="rounded-full"]');
    expect(await controls.count()).toBe(4);
    for (const one of await controls.all()) {
      expect((await one.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
}

test('the card, its logo and its title stay where they are on every step', async ({ page }) => {
  test.setTimeout(300_000);
  for (const [, width, height] of sizes) {
    const places = new Set<string>();
    for (const name of ['signin', 'signin-empty', 'signin-password', 'signin-wrong', 'code']) {
      const view = views.find((one) => one.name === name)!;
      const open = await stage(page, pages.origin, view, brands[0]);
      await open('light', width, height);
      const tops = [page.getByRole('main'), page.getByRole('heading', { level: 1 })];
      const boxes = await Promise.all(tops.map(async (one) => (await one.boundingBox())!.y));
      places.add(boxes.join(' '));
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    }
    expect([...places]).toHaveLength(1);
  }
});

test('a logo begins at the padding of the card, a mark as a wide one', async ({ page }) => {
  for (const brand of brands) {
    const open = await stage(page, pages.origin, signinOf(brand), brand);
    for (const [, width, height] of sizes) {
      await open('light', width, height);
      const card = (await page.getByRole('main').boundingBox())!;
      const logo = (await page.getByRole('img', { name: brand.name }).boundingBox())!;
      expect(Math.abs(logo.y - card.y - (logo.x - card.x))).toBeLessThanOrEqual(1);
      expect(logo.height).toBeLessThanOrEqual(brand.name === 'iRaven' ? 22 : 54);
    }
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('a slow logo holds the card back, and the title does not move when it has come', async ({
  page,
}) => {
  const brand = brands[3];
  const open = await stage(page, pages.origin, signinOf(brand), brand);
  let loaded = () => {};
  const held = new Promise<void>((end) => (loaded = end));
  await page.context().route('**/brand/*.svg', async (route) => {
    await held;
    await route.fallback();
  });
  const opened = open('light', 1280, 820);
  await expect(page.getByRole('status')).toHaveText('Loading');
  await expect(page.getByRole('heading')).toHaveCount(0);
  loaded();
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeVisible();
  const first = await title.boundingBox();
  await opened;
  expect(await title.boundingBox()).toEqual(first);
  const logo = (await page.getByRole('img', { name: brand.name }).boundingBox())!;
  expect(logo.height).toBeLessThanOrEqual(22);
  expect(first!.y - logo.y - logo.height).toBeCloseTo(24, 0);
});

test('a logo that hangs holds the card for a second and a signed-in page not at all', async ({
  page,
}) => {
  const brand = brands[3];
  const card = await stage(page, pages.origin, signinOf(brand), brand);
  let loaded = () => {};
  const held = new Promise<void>((end) => (loaded = end));
  await page.context().route('**/brand/*.svg', async (route) => {
    await held;
    await route.fallback();
  });
  const title = page.getByRole('heading', { level: 1 });
  // `stage` waits for a quiet network, which does not come before the logo.
  const opened = card('light', 1280, 820);
  await expect(title).toBeVisible();
  const first = await title.boundingBox();
  loaded();
  await opened;
  await expect(page.getByRole('img', { name: brand.name })).toBeVisible();
  expect(await title.boundingBox()).toEqual(first);

  // The clock of the page is not used: the longest wait of the card is 1 second, and here there is none.
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  const home = views.find((one) => one.name === 'home')!;
  const open = await stage(page, pages.origin, home, brand);
  await page.context().route('**/brand/*.svg', () => {});
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, wait = 0) =>
      later(run, wait === 1000 ? 600_000 : wait)) as typeof window.setTimeout;
  });
  void open('light', 1280, 820).catch(() => {});
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
});

test('the line of the button in a mail is seen on its card, in the colour of every brand', async ({
  page,
}) => {
  const html = readFileSync('mail/en/verify_email.html', 'utf8');
  for (const { color: colour } of brands) {
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.setContent(html.replaceAll('{{brand_color}}', colour));
      const line = await paint(page.locator('td.b'), 'backgroundColor');
      const card = await paint(page.locator('table.card'), 'backgroundColor');
      expect(contrast(line, card), `${colour}, ${theme}: ${line}`).toBeGreaterThanOrEqual(3);
    }
  }
});

test('the title stands at the same height on every page of a signed-in person', async ({ page }) => {
  for (const [, width, height] of sizes) {
    const tops = new Set<number>();
    for (const name of ['home', 'profile', 'security', 'keys', 'usage', 'access']) {
      const view = views.find((one) => one.name === name)!;
      const open = await stage(page, pages.origin, view, brands[0]);
      await open('light', width, height);
      tops.add((await page.getByRole('heading', { level: 1 }).boundingBox())!.y);
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    }
    expect([...tops]).toHaveLength(1);
  }
});

test('the word on a button of the key table stands on one line', async ({ page }) => {
  const view = views.find((one) => one.name === 'keys')!;
  const open = await stage(page, pages.origin, view, brands[0]);
  for (const [, width, height] of sizes) {
    await open('light', width, height);
    for (const one of await page.getByRole('button', { name: 'Revoke this key' }).all()) {
      expect((await one.boundingBox())!.height).toBeLessThanOrEqual(44);
    }
  }
});

test('a chosen secret is read in the light and in the dark', async ({ page }) => {
  const view = views.find((one) => one.name === 'new-key-dialog')!;
  const open = await stage(page, pages.origin, view, brands[0]);
  for (const theme of ['light', 'dark'] as const) {
    await open(theme, 1280, 820);
    const painted = await page
      .getByRole('dialog')
      .locator('code, output, pre')
      .first()
      .evaluate((one) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const draw = canvas.getContext('2d')!;
        const { color, backgroundColor } = getComputedStyle(one, '::selection');
        return [color, backgroundColor].map((colour) => {
          draw.fillStyle = colour;
          draw.fillRect(0, 0, 1, 1);
          return [...draw.getImageData(0, 0, 1, 1).data];
        });
      });
    expect(painted[1]![3]).toBe(255);
    expect(contrast(painted[0]!.slice(0, 3), painted[1]!.slice(0, 3))).toBeGreaterThanOrEqual(4.5);
  }
});

test('a reload on the question of the password asks for the address again', async ({ page }) => {
  const open = await stage(page, pages.origin, signinOf(brands[0]), brands[0]);
  await open('light', 390, 800);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Email')).toHaveValue('');
  await expect(page.getByLabel('Password')).toHaveCount(0);
});

test('a long name, a long host and a long address stay in a window of 320', async ({ page }) => {
  const name = 'Rabenschwarmverwaltungsgesellschaft'.repeat(2);
  const view = signinOf(brands[0]);
  const brand = { json: { ...answerOf(brands[0]), name } };
  const open = await stage(
    page,
    pages.origin,
    { ...view, with: { ...view.with, '/odin/v1/brand': brand } },
    brands[0],
  );
  await open('light', 320, 640);
  await page.getByLabel('Email').fill(`${'a'.repeat(64)}@${'b'.repeat(60)}.example.org`);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  const right = await page
    .getByRole('main')
    .evaluate((card) =>
      Math.max(...[...card.querySelectorAll('*')].map((one) => one.getBoundingClientRect().right)),
    );
  expect(right).toBeLessThanOrEqual(320);
});
