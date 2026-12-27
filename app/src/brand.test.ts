// The customer's colour on the main button: seen on the card, and its word is read.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { brandTokens, contrast } from '@iraven/odin-ui';
import { expect, test } from 'vitest';

import { colours } from '../../node_modules/@iraven/odin-ui/src/__fixtures__/expected';
import { brands } from '../e2e/brands';
import { CEILING, FLOOR, GREY, groundsOf, lchOf, seenTokens } from './boot/brand';

const css = readFileSync(
  resolve(import.meta.dirname, '../../node_modules/@iraven/odin-ui/src/tokens.css'),
  'utf8',
);
const [light = '', dark = ''] = css.split(/^\[data-theme='dark'\]/m);
const ground = (of: string, name: string) =>
  new RegExp(`--color-${name}: (#[0-9a-f]{6})`).exec(of)![1]!;
const usual = brandTokens('');
type Fill = '--color-primary' | '--color-primary-hover' | '--color-primary-pressed';

const grounds = {
  button: ['card', 'surface-raised'],
  all: ['card', 'surface-raised', 'background', 'frame', 'chosen'],
};

test('the grounds are those of the design', () => {
  for (const [theme, of] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    for (const kind of ['button', 'all'] as const) {
      expect(groundsOf(theme)[kind]).toEqual(grounds[kind].map((name) => ground(of, name)));
    }
  }
});

test.each([
  ...Object.entries(colours.brands),
  ...brands.map((one) => [one.name, one.color] as [string, string]),
])('%s %s', (_, colour) => {
  const tokens = seenTokens(colour);
  if (brandTokens(colour).light['--color-primary'] === usual.light['--color-primary']) {
    expect(tokens).toEqual(usual);
    return;
  }
  const own = lchOf(colour);
  for (const [theme, of] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    const one = tokens[theme];
    const fill = one['--color-primary'];
    const word = one['--color-primary-text'];
    for (const name of grounds.button) {
      expect(contrast(fill, ground(of, name)), name).toBeGreaterThanOrEqual(3);
    }
    for (const name of grounds.all) {
      const mark = one['--color-primary-on-surface'];
      expect(contrast(mark, ground(of, name)), name).toBeGreaterThanOrEqual(3);
    }
    for (const shade of ['', '-hover', '-pressed'] as const) {
      expect(contrast(word, one[`--color-primary${shade}`]), shade).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      new Set(['', '-hover', '-pressed'].map((k) => one[`--color-primary${k}` as Fill])).size,
    ).toBe(3);
    // Ink or white, by the higher contrast.
    const ink = ground(light, 'primary-text');
    const other = word === ink ? ground(light, 'card') : ink;
    expect(contrast(word, fill)).toBeGreaterThanOrEqual(contrast(other, fill));

    const now = lchOf(fill);
    if (theme === 'dark') expect(now.l).toBeLessThanOrEqual(CEILING + 0.002);
    if (own.c < GREY) expect(now.c).toBeLessThan(GREY + 0.002);
    else {
      // The same hue, to three degrees: a channel has only 256 steps.
      const turn = Math.abs(now.h - own.h);
      expect(Math.min(turn, 2 * Math.PI - turn)).toBeLessThan(0.055);
      // Every one of these colours has the floor to give at the lightness it comes to.
      if (fill !== colour) expect(now.c).toBeGreaterThanOrEqual(FLOOR - 0.002);
    }
  }
});

test('Skein, a pale colour, is a teal on light and no grey', () => {
  const { l, c } = lchOf(
    seenTokens(brands.find((one) => one.name === 'Skein')!.color).light['--color-primary'],
  );
  expect(l).toBeLessThan(0.6);
  expect(c).toBeGreaterThanOrEqual(FLOOR - 0.002);
});
