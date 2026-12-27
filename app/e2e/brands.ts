// The four brands of iRaven, each with its own Odin, as test brands: a name, a logo for light and for
// dark, a colour. The design gives every product the same orange; the colours of three are chosen to
// try the rule of the shades: a dark one, a pale one, and a full one on which neither ink nor white is
// read until it is moved. The marks are those of the design folder.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const marks = join(import.meta.dirname, '../../../yggdrasil/design/iraven/logo');

export const brands = [
  { name: 'Aviary', color: '#ff8a5c', light: 'raven-ink', dark: 'raven-white' },
  { name: 'Preen', color: '#5b2a78', light: 'raven-ink-left', dark: 'raven-white-left' },
  { name: 'Skein', color: '#d6eee9', light: 'raven-ink', dark: 'raven-white' },
  { name: 'iRaven', color: '#0078ff', light: 'iraven-ink', dark: 'iraven-white' },
] as const;

export type TestBrand = (typeof brands)[number];

/** The host an application of the brand returns to. */
export const hostOf = (brand: TestBrand) =>
  brand.name === 'iRaven' ? 'iraven.io' : `${brand.name.toLowerCase()}.iraven.io`;

/** The public answer of Odin for the brand. */
export const answerOf = (brand: TestBrand) => ({
  name: brand.name,
  color: brand.color,
  logo_url: `/brand/${brand.light}.svg`,
  logo_dark_url: `/brand/${brand.dark}.svg`,
});

/** The file of a mark, for an address as `answerOf` gives it. */
export function markAt(pathname: string): string | undefined {
  const name = /^\/brand\/([a-z-]+)\.svg$/.exec(pathname)?.[1];
  const known = brands.some((one) => one.light === name || one.dark === name);
  return known ? readFileSync(join(marks, `${name}.svg`), 'utf8') : undefined;
}
