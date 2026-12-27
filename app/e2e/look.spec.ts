// Every view of views.ts, measured: nothing is cut or lies over another at six widths, with text twice
// the size and with words half as long again; axe in both themes; every control is reached by keyboard
// with a focus that is seen; nothing moves with Reduce Motion; the focus stays in forced colours and
// with more contrast. A new view is covered by its entry. Raw colours and old names are found by
// "npm run check". It needs "npm run build" and Go, no stack.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { answer as portalMail } from '../../scripts/build-mail.mjs';
import { answer as consoleMail } from '../../../yggdrasil/scripts/build-mail.mjs';
import { brands } from './brands';
import { serve } from './serve';
import { stage, views, type View } from './views';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const widths = [360, 390, 768, 1024, 1280, 1600];

test.use({ timezoneId: 'Europe/Amsterdam', locale: 'en-GB' });
test.describe.configure({ mode: 'parallel' });
// The machine may be busy. The limits only end what hangs.
test.setTimeout(900_000);

let pages: Awaited<ReturnType<typeof serve>>;
test.beforeAll(async () => {
  pages = await serve();
});
test.afterAll(() => pages?.stop());

/** What is cut, sticks out or lies over another. A dialog or a menu that is open is all that counts. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const layers = document.querySelectorAll(
      '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]',
    );
    const scope = layers[layers.length - 1] ?? document.body;
    const wide = document.documentElement.scrollWidth - window.innerWidth;
    if (wide > 0) found.push(`the page is ${wide} px wider than the screen`);
    const texts: { box: DOMRect; of: Element; text: string }[] = [];
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const of = node.parentElement!;
      const text = node.textContent!.trim();
      if (!text || !of.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        continue;
      if (of.closest('option, .sr-only, [aria-hidden=true] svg, svg[aria-hidden=true]')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // Where an ancestor scrolls or shortens with dots, what it hides is not lost.
      let seen: { left: number; right: number; top: number; bottom: number } | null = null;
      let cutter: Element | null = null;
      let soft = false;
      for (let up: Element | null = of; up && up !== document.body; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none') soft = true;
        if (/auto|scroll/.test(style.overflowX + style.overflowY)) soft = true;
        if (!cutter && /hidden|clip/.test(style.overflowX + style.overflowY)) {
          cutter = up;
          seen = up.getBoundingClientRect();
        }
      }
      if (seen && seen.right - seen.left <= 1) continue;
      for (const box of range.getClientRects()) {
        if (box.width < 2) continue;
        if (!soft && box.right > window.innerWidth + 1) found.push(`off the screen: ${text}`);
        if (!soft && seen && (box.right > seen.right + 2 || box.left < seen.left - 2)) {
          found.push(`cut: ${text}`);
        }
        if (!soft) texts.push({ box, of, text });
      }
    }
    for (const [at, one] of texts.entries()) {
      for (const two of texts.slice(at + 1)) {
        if (one.of === two.of || one.of.contains(two.of) || two.of.contains(one.of)) continue;
        const across =
          Math.min(one.box.right, two.box.right) - Math.max(one.box.left, two.box.left);
        const down = Math.min(one.box.bottom, two.box.bottom) - Math.max(one.box.top, two.box.top);
        // The boxes of two lines may touch by their leading.
        if (across > 3 && down > Math.min(one.box.height, two.box.height) / 3) {
          found.push(`over one another: "${one.text}" and "${two.text}"`);
        }
      }
    }
    // A control whose words do not fit in it.
    for (const one of scope.querySelectorAll('button, a[href], [role=tab], [role=menuitem]')) {
      if (!one.checkVisibility() || !one.textContent?.trim()) continue;
      // The link past the frame is only for the reader of the screen until it has the focus.
      if (one.matches('.sr-only')) continue;
      const style = getComputedStyle(one);
      if (style.display === 'inline' || style.textOverflow === 'ellipsis') continue;
      if (one.querySelector('.truncate, .sr-only')) continue;
      if (one.scrollWidth > one.clientWidth + 2) {
        found.push(`does not fit its control: ${one.textContent.trim()}`);
      }
    }
    return [...new Set(found)];
  });

async function judged(page: Page) {
  await page.evaluate(axe);
  // An open menu or dialog hides the page behind it from a screen reader, so it is judged alone; and a
  // page that loads has no title yet, because the server says which page it becomes.
  const over = '[role=menu], [role$=dialog]';
  const alone = await page.locator(over).first().isVisible();
  const titled = !(await page.getByText('Loading').first().isVisible());
  return page.evaluate(
    async ([where, titled]) => {
      const { axe: run } = window as unknown as { axe: typeof import('axe-core') };
      const { violations } = await run.run(where, {
        rules: { 'page-has-heading-one': { enabled: titled } },
      });
      return violations.flatMap((one) => one.nodes.map((node) => `${one.id}: ${node.html}`));
    },
    [alone ? over : 'html', titled && !alone] as const,
  );
}

/** In a menu the arrows go from one choice to the next, and each shows that it has the focus. */
async function byArrows(page: Page) {
  const items = page.locator('[role=menu] [role^=menuitem]');
  const found: string[] = [];
  const reached = new Set<string>();
  for (let k = 0; k < (await items.count()); k += 1) {
    const before = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press('ArrowDown');
    // The menu moves the focus a moment after the key.
    await page
      .waitForFunction((one) => document.activeElement !== one, before, { timeout: 1000 })
      .catch(() => {});
    const at = await page.evaluate(() => {
      const one = document.activeElement as HTMLElement;
      const style = getComputedStyle(one);
      const ring = style.outlineStyle !== 'none' || style.boxShadow !== 'none';
      const ground = style.backgroundColor !== 'rgba(0, 0, 0, 0)';
      return { text: one.textContent ?? '', seen: ring || ground };
    });
    reached.add(at.text);
    if (!at.seen) found.push(`no focus seen: ${at.text}`);
  }
  if (reached.size < (await items.count())) found.push('not every choice is reached by the arrows');
  return found;
}

/** Tab goes through the view: what is not reached, and what has the focus without a line or a ring. */
async function byKeyboard(page: Page, forced = false) {
  if (await page.locator('[role=menu]').isVisible()) return byArrows(page);
  const many = await page.evaluate(() => {
    const layers = document.querySelectorAll('[role=dialog], [role=alertdialog]');
    const scope = layers[layers.length - 1] ?? document.body;
    let n = 0;
    for (const one of scope.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [tabindex]',
    )) {
      if (one.tabIndex < 0 || one.matches(':disabled') || one.closest('[inert]')) continue;
      // The guards of a dialog or a menu send the focus back and are no control.
      if (one.matches('[data-radix-focus-guard]')) continue;
      if (!one.checkVisibility({ visibilityProperty: true })) continue;
      // Of one group of choices the keyboard reaches one, and the arrows the others.
      if (one.matches('input[type=radio]:not(:checked)')) continue;
      one.dataset['reach'] = String(n++);
    }
    // The keyboard starts at the top of the page, as for somebody who has just come.
    if (layers.length === 0) {
      document.body.tabIndex = -1;
      document.body.focus();
      document.body.removeAttribute('tabindex');
    }
    return n;
  });
  const reached = new Set<string>();
  const unseen = new Set<string>();
  for (let k = 0; k < many + 8 && reached.size < many; k += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate((forced) => {
      const one = document.activeElement as HTMLElement | null;
      if (!one || one === document.body) return null;
      let ring = false;
      for (let up: Element | null = one, n = 0; up && n < 3; up = up.parentElement, n += 1) {
        const style = getComputedStyle(up);
        if (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ring = true;
        if (!forced && style.boxShadow !== 'none' && up.matches(':focus-within')) ring = true;
      }
      return { id: one.dataset['reach'], ring, html: one.outerHTML.slice(0, 120) };
    }, forced);
    if (!at) continue;
    if (at.id !== undefined) reached.add(at.id);
    if (!at.ring) unseen.add(`no focus seen: ${at.html}`);
  }
  const missed = await page.evaluate(
    (reached) =>
      [...document.querySelectorAll<HTMLElement>('[data-reach]')]
        .filter((one) => !reached.includes(one.dataset['reach']!))
        .map((one) => `not reached: ${one.outerHTML.slice(0, 120)}`),
    [...reached],
  );
  return [...missed, ...unseen];
}

const moving = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((one) => {
        const timing = one.effect?.getComputedTiming();
        return one.playState === 'running' && Number(timing?.duration) > 100;
      })
      .map(
        (one) =>
          `moves: ${(one.effect as KeyframeEffect).target?.outerHTML.slice(0, 120) ?? 'unknown'}`,
      ),
  );

const twiceTheText = (page: Page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>('body, body *')];
    const sizes = all.map((one) => {
      const style = getComputedStyle(one);
      return [parseFloat(style.fontSize), parseFloat(style.lineHeight)] as const;
    });
    // The lines of the tokens are in px, so they grow with their letters, as with a zoom of the text.
    all.forEach((one, k) => {
      const [size, line] = sizes[k]!;
      one.style?.setProperty('font-size', `${size * 2}px`);
      if (line) one.style?.setProperty('line-height', `${line * 2}px`);
    });
    // An open menu is placed anew, as after a zoom.
    window.dispatchEvent(new Event('resize'));
    return new Promise<void>((done) => setTimeout(done, 100));
  });

const longerWords = (page: Page) =>
  page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!.trim();
      if (!text || node.parentElement!.closest('svg, style, script')) continue;
      node.textContent = `${node.textContent} ${text.slice(0, Math.ceil(text.length / 2))}`;
    }
    // An open menu that grew is placed anew a moment later.
    window.dispatchEvent(new Event('resize'));
    return new Promise<void>((done) => setTimeout(done, 100));
  });

async function measure(page: Page, view: View) {
  const open = await stage(page, pages.origin, view, brands[0]);
  const found: string[] = [];
  const say = (where: string, list: string[]) =>
    found.push(...list.map((one) => `${where}: ${one}`));

  await open('light', 1280, 820);
  say('light', await judged(page));
  say('reduce motion', await moving(page));
  say('keyboard', await byKeyboard(page));
  for (const width of widths) {
    await open('light', width, width < 600 ? 800 : 900);
    say(`${width}`, await faults(page));
  }
  for (const width of [390, 1280]) {
    await open('light', width, 800);
    await twiceTheText(page);
    say(`text twice, ${width}`, await faults(page));
    await open('light', width, 800);
    await longerWords(page);
    say(`longer words, ${width}`, await faults(page));
  }
  await open('dark', 390, 800);
  say('dark', await judged(page));
  await page.emulateMedia({ forcedColors: 'active', contrast: 'more' });
  say('forced colours', await faults(page));
  say('forced colours', await byKeyboard(page, true));

  expect(found).toEqual([]);
}

for (const view of views) {
  test(`${view.no} ${view.name} @look`, ({ page }) => measure(page, view));
}

// The mails of both repositories: a phone of 320 px, light and dark, pictures not loaded, in the colour
// of a customer as the sender gives it (brand_accent and the word on it).
const customers = [
  ['#ff8a5c', '#1a1a1a'],
  ['#5b2a78', '#ffffff'],
  ['#cfe8ff', '#1a1a1a'],
] as const;
const folders = [
  [fileURLToPath(new URL('../../mail', import.meta.url)), portalMail],
  [fileURLToPath(new URL('../../../yggdrasil/mail', import.meta.url)), consoleMail],
] as const;
for (const [folder, answer] of folders) {
  const sample: Record<string, Record<string, string>> = JSON.parse(
    readFileSync(join(folder, 'sample.json'), 'utf8'),
  );
  const languages = readdirSync(folder).filter((one) => /^[a-z]{2}$/.test(one));
  for (const [name, values] of Object.entries(sample)) {
    test(`mail ${name} @look`, async ({ page }) => {
      const found: string[] = [];
      await page.context().route('**/*', (route) => route.abort());
      await page.setViewportSize({ width: 320, height: 640 });
      for (const language of languages) {
        for (const [accent, word] of customers) {
          const filled: Record<string, string> = {
            ...values,
            brand_color: accent,
            brand_accent: accent,
            brand_on_accent: word,
            brand_logo_url: 'https://odin.example.test/mark.svg',
            brand_logo_dark_url: 'https://odin.example.test/mark.svg',
          };
          const html = answer(folder, language, name).html.replace(
            /\{\{(\w+)\}\}/g,
            (_: string, key: string) => filled[key] ?? '',
          );
          for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            await page.setContent(html);
            const where = `${language} ${accent} ${colorScheme}`;
            found.push(...(await faults(page)).map((one) => `${where}: ${one}`));
            // A mail has no landmarks and no first heading of a page.
            const rules = await judged(page);
            found.push(
              ...rules
                .filter((one) => !/^(region|landmark|page-has)/.test(one))
                .map((one) => `${where}: ${one}`),
            );
            const shots = process.env['PICTURES'];
            if (shots && language === 'en') {
              await page.screenshot({
                path: join(shots, `mail-${name}-${colorScheme}-320-${accent.slice(1)}.png`),
                fullPage: true,
              });
            }
          }
        }
      }
      expect(found).toEqual([]);
    });
  }
}
