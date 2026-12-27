// What is read before the first page. All three
// routes are public. A wrong or missing answer leaves the defaults.
import { isRecord, textOf } from '../api/read';

export type Part = 'safe' | 'usage' | 'keys' | 'access';

export interface Portal {
  languages: string[];
  defaultLanguage: string;
  parts: Record<Part, boolean>;
  signinTitle: Record<string, string>;
  signinText: Record<string, string>;
  termsUrl: string | undefined;
  privacyUrl: string | undefined;
  supportUrl: string | undefined;
  /** 'safe', 'account' or an https address. */
  home: string;
  /** Whether the installation runs Huginn, the product behind the models. */
  models: boolean;
  /** Whether it runs Muninn, which keeps a user's own data. */
  memory: boolean;
  /** Whether it runs Saga, which keeps records of calls. */
  records: boolean;
}

export interface Brand {
  name: string;
  logo: string | undefined;
  /** For dark grounds; without it the first one stands there too. */
  logoDark: string | undefined;
  /** The logo is a word, more than twice as wide as high. Absent while the logo has not loaded. */
  wide?: boolean;
  /** Says the same as soon as the logo is there, for a page that does not wait for it. */
  sized?: Promise<boolean>;
  color: string | undefined;
}

export interface Boot {
  /** 'fresh' has no owner yet; in 'setup' the owner exists and has to sign in to finish. */
  state: 'fresh' | 'setup' | 'installed';
  brand: Brand;
  portal: Portal;
}

const WAIT_MS = 10_000;

/** A path of this installation, or an https address. */
function address(value: unknown): string | undefined {
  const text = textOf(value);
  if (text.startsWith('https://')) return text;
  return text.startsWith('/') && !text.startsWith('//') && !text.includes('\\') ? text : undefined;
}

function perLanguage(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
}

export function readBrand(body: unknown): Brand {
  const answer = isRecord(body) ? body : {};
  const color = textOf(answer['color']);
  return {
    name: textOf(answer['name']).trim(),
    logo: address(answer['logo_url']),
    logoDark: address(answer['logo_dark_url']),
    color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : undefined,
  };
}

/** `products` are those the installation says are on; without the list every one is. */
export function readPortal(body: unknown, products?: unknown): Portal {
  const runs = (name: string) => !Array.isArray(products) || products.includes(name);
  const safe = runs('muninn');
  const answer = isRecord(body) ? body : {};
  const list = answer['languages'];
  const languages = Array.isArray(list)
    ? list.filter((one): one is string => typeof one === 'string')
    : [];
  // Only a plain false switches a part off; every part is on by default.
  const on = (name: string) => answer[name] !== false;
  const home = textOf(answer['home']);
  return {
    languages: languages.length ? languages : ['en', 'nl', 'de'],
    defaultLanguage: textOf(answer['default_language']) || 'en',
    parts: {
      safe: safe && on('show_safe'),
      usage: runs('huginn') && on('show_usage'),
      keys: on('show_keys'),
      access: safe && on('show_access'),
    },
    signinTitle: perLanguage(answer['signin_title']),
    signinText: perLanguage(answer['signin_text']),
    termsUrl: address(answer['terms_url']),
    privacyUrl: address(answer['privacy_url']),
    supportUrl: address(answer['support_url']),
    home: home === 'account' || home.startsWith('https://') ? home : safe ? 'safe' : 'account',
    models: runs('huginn'),
    memory: safe,
    records: runs('saga'),
  };
}

async function ask(path: string): Promise<unknown> {
  try {
    const response = await fetch(new URL(path, window.location.origin), {
      signal: AbortSignal.timeout(WAIT_MS),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

export async function loadBoot(): Promise<Boot> {
  const [install, brand, portal] = await Promise.all(
    ['/odin/v1/install', '/odin/v1/brand', '/odin/v1/portal'].map(ask),
  );
  const state = isRecord(install) ? install['state'] : undefined;
  return {
    // Only an answer that says so: an Odin that does not answer is not an unfinished installation.
    state: state === 'fresh' || state === 'setup' ? state : 'installed',
    brand: readBrand(brand),
    portal: readPortal(portal, isRecord(install) ? install['products'] : undefined),
  };
}
