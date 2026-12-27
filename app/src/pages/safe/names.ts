// Names, texts and sizes made fit to be shown or saved under. Everything of a file goes through here
// before it is drawn. As the console's pages/data/names.ts, and stricter for a name: there a
// member reads, here a person decides by a name what to open or to delete.

// Signs that show nothing, or turn or hide what stands beside them. The two joiners and the choice
// between text and picture belong to the spelling of some scripts and to emoji.
const hidden =
  /[\p{Cc}\p{Zl}\p{Zp}\u2800]|(?!\u200C|\u200D|\uFE0E|\uFE0F)[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
// In a name also: those signs where they have no place, a space that is not the usual one, and
// spaces that cannot be counted on a page.
const odd = /(?<=^|[\x20-\x7F\p{Script=Latin}])(?:\u200C|\u200D|\uFE0E|\uFE0F)|(?! )\p{Zs}/gu;
const spaces = /(?<=^|\/) +| +(?=\/|$)| {2,}/g;

const code = (sign: string) =>
  `[U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`;
const codes = (signs: string) => [...signs].map(code).join('');

/** With every hidden sign written out. `lines`: a text, which keeps its spaces, tabs and lines. */
export function plain(text: string, lines = false): string {
  if (lines) return text.replace(hidden, (sign) => (/[\t\n\r]/.test(sign) ? sign : code(sign)));
  return text.replace(odd, code).replace(hidden, code).replace(spaces, codes);
}

/** At most so many characters, never half of one. */
function first(text: string, most: number): string {
  if (text.length <= most) return text;
  const last = text.charCodeAt(most - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most);
}

/** A name on the page: hidden signs written out, and not longer than a line or two. */
export function named(text: string, most = 120): string {
  const name = plain(text);
  return name.length <= most ? name : `${first(name, most)}…`;
}

/** A name inside a sentence: it has its own direction and does not turn the words around it. */
export const said = (text: string) => `\u2068${named(text)}\u2069`;

// Names that Windows keeps for devices, with any ending.
const device = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const longest = 150;

/** The name a file is saved under: the last part of its path without anything a system reads. */
export function fileName(path: string, id: string): string {
  const name = path
    .slice(path.lastIndexOf('/') + 1)
    .replace(hidden, '')
    .replace(/[\\:|"<>?*]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!name) return id;
  const safe = device.test(name) ? `_${name}` : name;
  const ending = /[^.](\.[^.]{1,20})$/.exec(safe)?.[1] ?? '';
  return safe.length <= longest ? safe : first(safe, longest - ending.length) + ending;
}

/** The folder a path lies in, with its slash. */
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** A path as a row of an open folder shows it: the next folder, what is between, and the name. */
export function split(path: string, open: string) {
  const rest = path.slice(open.length);
  const next = rest.indexOf('/') + 1;
  const last = rest.lastIndexOf('/') + 1;
  return {
    folder: rest.slice(0, next),
    between: rest.slice(next, last),
    name: rest.slice(last),
    /** The path of the next folder. */
    opens: next ? open + rest.slice(0, next) : '',
  };
}

const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];

export function bytes(size: number, language: string): string {
  const step = size < 1000 ? 0 : Math.min(4, Math.floor(Math.log10(size) / 3));
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit: units[step]!,
    unitDisplay: step ? 'short' : 'long',
    maximumFractionDigits: 1,
  }).format(size / 1000 ** step);
}
