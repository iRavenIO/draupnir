// The customer's colour as the ground of the main button, one rule for both themes: the hue stays; the
// lightness moves away from the card, darker on light and lighter on dark, until the ground has 3 to 1
// against the card and a dialog, and one word, ink or white, has 4.5 to 1 on it, pointed at and pressed
// too; a colour that moves keeps at least its own chroma and never less than the floor. A colour that
// passes as it is does not move. On dark no ground is lighter than the ceiling: it would glare.
import { applyBrand, brandTokens, contrast, type BrandTokens, type Theme } from '@iraven/odin-ui';
import tokens from '@iraven/odin-ui/tokens.css?raw';

/** Chroma of OKLCH under which a darker shade of a pale colour reads as grey. */
export const FLOOR = 0.08;
/** What has less than this is a grey, and stays one: it has no hue to keep. */
export const GREY = 0.01;
/** The lightest ground on dark. */
export const CEILING = 0.86;
const SHAPE = 3;
const WORD = 4.5;
const STEP = 0.005;
// How far the shades are from the ground, in lightness: about as far as those of the design's own colour.
const SHADES = { light: { hover: -0.04, pressed: -0.07 }, dark: { hover: 0.04, pressed: -0.03 } };

type Triple = [number, number, number];
interface Lch {
  l: number;
  c: number;
  h: number;
}

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

// OKLCH, with the matrices of its author, Björn Ottosson.
export function lchOf(hex: string): Lch {
  const at = (from: number) => linear(parseInt(hex.slice(from, from + 2), 16) / 255);
  const [r, g, b] = [at(1), at(3), at(5)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const d = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, d),
    h: Math.atan2(d, a),
  };
}

function rgbOf({ l: L, c, h }: Lch): Triple {
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** The colour as the screen shows it: where it has less chroma to give, as much as it has. */
function hexOf(colour: Lch): string {
  let c = colour.c;
  const shown = () => rgbOf({ ...colour, c }).every((one) => one >= -0.001 && one <= 1.001);
  while (c > 0 && !shown()) c = Math.max(0, c - 0.002);
  const channel = (one: number) =>
    Math.round(Math.min(1, Math.max(0, one)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${rgbOf({ ...colour, c })
    .map(channel)
    .join('')}`;
}

/** The first colour on the way from the given one that passes. */
function move(colour: string, theme: Theme, passes: (hex: string) => boolean): string {
  const own = lchOf(colour);
  const glares = theme === 'dark' && own.l > CEILING;
  if (!glares && passes(colour)) return colour;
  const c = own.c < GREY ? own.c : Math.max(own.c, FLOOR);
  const way = theme === 'light' ? -STEP : STEP;
  for (let l = glares ? CEILING : own.l; l >= 0 && l <= 1; l += way) {
    const hex = hexOf({ ...own, l, c });
    if (passes(hex)) return hex;
  }
  return colour;
}

const words = [brandTokens('').light['--color-primary-text'], hexOf({ l: 1, c: 0, h: 0 })];
/** Ink or white, by the higher contrast. */
const wordOn = (ground: string) =>
  words.reduce((one, other) => (contrast(other, ground) > contrast(one, ground) ? other : one));

const themes = tokens.split(/^\[data-theme='dark'\]/m);
const ground = (theme: Theme, name: string) =>
  new RegExp(`--color-${name}: (#[0-9a-f]{6})`).exec(
    themes[theme === 'light' ? 0 : 1] ?? '',
  )?.[1] ?? '';
/** What the button stands on, and what a thin shape can. */
export const groundsOf = (theme: Theme) => {
  const button = ['card', 'surface-raised'].map((name) => ground(theme, name));
  const others = ['background', 'frame', 'chosen'].map((name) => ground(theme, name));
  return { button, all: [...button, ...others] };
};

function tokensOf(colour: string, theme: Theme): BrandTokens {
  const grounds = groundsOf(theme);
  const by = SHADES[theme];
  const shade = (ground: string, step: number) => {
    const one = lchOf(ground);
    // Near black nothing is left in that direction, or it is not seen: then further, or the other way.
    const shades = [1, 2, 3, 4, 5]
      .flatMap((k) => [k * step, -k * step])
      .map((by) => hexOf({ ...one, l: Math.min(1, Math.max(0, one.l + by)) }));
    return shades.find((hex) => contrast(hex, ground) >= 1.05) ?? ground;
  };
  const seen = (hex: string, on: string[]) => on.every((ground) => contrast(hex, ground) >= SHAPE);
  const fill = move(colour, theme, (hex) => {
    const word = wordOn(hex);
    return (
      seen(hex, grounds.button) &&
      [hex, shade(hex, by.hover), shade(hex, by.pressed)].every(
        (one) => contrast(word, one) >= WORD,
      )
    );
  });
  return {
    '--color-primary': fill,
    '--color-primary-text': wordOn(fill),
    '--color-primary-hover': shade(fill, by.hover),
    '--color-primary-pressed': shade(fill, by.pressed),
    // For thin shapes: seen on every ground.
    '--color-primary-on-surface': move(colour, theme, (hex) => seen(hex, grounds.all)),
  };
}

/** The tokens of a customer's colour, for both themes; the design's own colour keeps its values. */
export function seenTokens(colour: string): Record<Theme, BrandTokens> {
  const usual = brandTokens('');
  const own = colour.toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(own) || own === usual.light['--color-primary']) return usual;
  return { light: tokensOf(own, 'light'), dark: tokensOf(own, 'dark') };
}

let sheet: CSSStyleSheet | undefined;

export function showBrand(colour: string) {
  applyBrand(colour);
  // After the package's own sheet, so that this one is the later word.
  if (!document.adoptedStyleSheets) return;
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  const made = seenTokens(colour);
  const rule = (selector: string, theme: Theme) =>
    `${selector}{${Object.entries(made[theme])
      .map(([name, value]) => `${name}:${value}`)
      .join(';')}}`;
  sheet.replaceSync(
    rule(':root,[data-theme="light"]', 'light') + rule('[data-theme="dark"]', 'dark'),
  );
}
