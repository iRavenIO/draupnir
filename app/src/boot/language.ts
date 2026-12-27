// The language. The words of a language are loaded when
// it is chosen.
import { createInstance } from 'i18next';
import type { i18n as I18n } from 'i18next';

export const LANGUAGE_KEY = 'odin.portal.language';

type Words = { default: Record<string, unknown> };

const files = import.meta.glob<Words>('../../../locales/*.json');
const loaders = new Map(
  Object.entries(files).map(([path, load]) => [path.replace(/^.*\/|\.json$/g, ''), load]),
);

/** The languages that have a file. */
export const present = [...loaders.keys()];

/** The setting cut to the files that exist. English is there when nothing else is. */
export function offered(setting: readonly string[], files: readonly string[] = present): string[] {
  const result = [...new Set(setting)].filter((code) => files.includes(code));
  return result.length ? result : ['en'];
}

const primary = (tag: string) => tag.split('-')[0]?.toLowerCase() ?? '';

function match(tag: string | undefined, among: readonly string[]): string | undefined {
  if (!tag) return undefined;
  return (
    among.find((code) => code.toLowerCase() === tag.toLowerCase()) ??
    among.find((code) => primary(code) === primary(tag))
  );
}

export function choose(from: {
  /** The user's own choice: the profile when signed in, else what this browser keeps. */
  own: string | undefined;
  browser: readonly string[];
  offered: readonly string[];
  fallback: string;
}): string {
  const found =
    match(from.own, from.offered) ??
    from.browser.map((tag) => match(tag, from.offered)).find(Boolean);
  return (
    found ?? match(from.fallback, from.offered) ?? match('en', from.offered) ?? from.offered[0]!
  );
}

export function createI18n(): I18n {
  const i18n = createInstance();
  void i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: {},
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return i18n;
}

export async function loadLanguage(i18n: I18n, code: string): Promise<void> {
  // English too: an added file may lack a key.
  for (const one of new Set(['en', code])) {
    const load = loaders.get(one);
    if (load && !i18n.hasResourceBundle(one, 'translation')) {
      i18n.addResourceBundle(one, 'translation', (await load()).default);
    }
  }
  await i18n.changeLanguage(code);
  document.documentElement.lang = code;
}
