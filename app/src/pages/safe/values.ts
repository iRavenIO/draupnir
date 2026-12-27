// What is typed for a number or a moment, and what is stored of it. Nothing is rounded.
import type { Value } from './sql';

const most = 2n ** 63n - 1n;

/** A number where JavaScript holds it exactly, else its digits. */
function whole(n: bigint, exact: boolean): Value | undefined {
  if (n >= -BigInt(Number.MAX_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(n);
  }
  return exact && n <= most && n >= -most - 1n ? n.toString() : undefined;
}

/** The digits of a written number that say something. */
const digits = (text: string) =>
  text
    .replace(/e.*$/i, '')
    .replace(/[-.]/g, '')
    .replace(/^0+|0+$/g, '');

/** German and Dutch write a decimal comma and group with points; English the other way round. */
const marks = (language: string): [string, string] =>
  /^(de|nl)/.test(language) ? [',', '.'] : ['.', ','];

/** The text without its group marks and with a point; nothing where it is no number here. */
function plain(typed: string, language: string): string | undefined {
  const [point, group] = marks(language).map((mark) => `\\${mark}`);
  const form = new RegExp(
    `^-?([1-9]\\d{0,2}(${group}\\d{3})+|\\d*)(${point}\\d*)?(e[+-]?\\d+)?$`,
    'i',
  );
  if (!form.test(typed) || !/^-?[.,]?\d/.test(typed)) return undefined;
  const [mark, between] = marks(language);
  return typed.replaceAll(between, '').replace(mark, '.');
}

/**
 * What is stored for what was typed; undefined while it does not fit the language or cannot be kept
 * exactly. `exact` says that the column keeps a whole number of any length that SQLite has.
 */
export function numberOf(
  typed: string,
  cents: boolean,
  exact: boolean,
  language: string,
): Value | undefined {
  if (!typed.trim()) return null;
  const text = plain(typed.trim(), language);
  if (text === undefined) return undefined;
  if (cents) {
    const found = /^(-?)(\d+)(?:\.(\d{0,2}))?$/.exec(text);
    if (!found) return undefined;
    const [, sign, units, rest = ''] = found;
    const n = BigInt(units!) * 100n + BigInt(rest.padEnd(2, '0'));
    return whole(sign ? -n : n, exact);
  }
  if (/^-?\d+$/.test(text)) {
    const kept = whole(BigInt(text), exact);
    if (kept !== undefined) return kept;
  }
  const n = Number(text);
  return Number.isFinite(n) && digits(String(n)) === digits(text) ? n : undefined;
}

/** What stands in the field for a stored value. */
export function numberText(value: Value, cents: boolean, language: string): string {
  if (value === null || typeof value === 'object') return '';
  const [point] = marks(language);
  const text = String(value);
  if (!cents) return typeof value === 'number' ? text.replace('.', point) : text;
  if (!/^-?\d+$/.test(text)) {
    return typeof value === 'number' ? String(value / 100).replace('.', point) : text;
  }
  const sign = text.startsWith('-') ? '-' : '';
  const all = text.slice(sign.length).padStart(3, '0');
  return `${sign}${all.slice(0, -2)}${point}${all.slice(-2)}`;
}

const two = (n: number) => String(n).padStart(2, '0');

/** A moment as the picker wants it, in the time of the person. Stored seconds stay. */
export function local(value: string): string {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return '';
  const year = String(at.getFullYear()).padStart(4, '0');
  const day = `${year}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return `${day}T${time}${at.getSeconds() ? `:${two(at.getSeconds())}` : ''}`;
}

/** A browser gives a year digit by digit: only four digits from 1000 on are a year. */
export const wholeDay = (typed: string) => /^[1-9]\d{3}-/.test(typed);
