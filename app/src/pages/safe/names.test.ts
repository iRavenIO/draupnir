import { describe, expect, test } from 'vitest';

import { bytes, fileName, folderOf, named, plain, said, split } from './names';

describe('a name cannot pass for another', () => {
  test.each([
    // Turns the end of the name round: this one ends in .exe.
    ['bill\u202Efdp.exe', 'bill[U+202E]fdp.exe'],
    ['a\u200Fb', 'a[U+200F]b'],
    ['a\u0000b\tc', 'a[U+0000]b[U+0009]c'],
    ['a\u2028b', 'a[U+2028]b'],
    ['zero\u200Bwidth', 'zero[U+200B]width'],
    ['soft\u00ADhyphen', 'soft[U+00AD]hyphen'],
    // Letters and signs that show nothing.
    ['x\u3164', 'x[U+3164]'],
    ['x\u2800y', 'x[U+2800]y'],
    ['x\u{E0041}y', 'x[U+E0041]y'],
    // Spaces that look like another, or cannot be counted on the page.
    ['a\u00A0b', 'a[U+00A0]b'],
    ['a  b', 'a[U+0020][U+0020]b'],
    [' a', '[U+0020]a'],
    ['a ', 'a[U+0020]'],
    ['work /plan', 'work[U+0020]/plan'],
    // A joiner has no place after a Latin letter.
    ['re\u200Dport', 're[U+200D]port'],
  ])('%j', (name, shown) => expect(plain(name)).toBe(shown));

  test.each([
    'plan b.md',
    'Überraschung/日本語.txt',
    'نامه.md',
    // A joiner that belongs to the spelling, and one in an emoji.
    'می\u200Cخواهم.md',
    '👩\u200D💻 ❤\uFE0F.md',
    '../..%2f?#&.md',
    '$t(common.help) {{name}}',
  ])('%s stays as it is', (name) => expect(plain(name)).toBe(name));
});

test('a text keeps its spaces and lines, and hides nothing else', () => {
  expect(plain('a  b\n\tc \r\n\u202Ed', true)).toBe('a  b\n\tc \r\n[U+202E]d');
});

test('a long name is cut, and never in the middle of a sign', () => {
  expect(named('a'.repeat(200))).toBe(`${'a'.repeat(120)}…`);
  expect(named(`${'a'.repeat(3)}👩`, 4)).toBe('aaa…');
  expect(said('a')).toBe('\u2068a\u2069');
});

test('the name a file is saved under holds nothing that a system reads', () => {
  expect(fileName('work/plan.md', 'fil_1')).toBe('plan.md');
  expect(fileName('bill\u202Efdp.exe', 'fil_1')).toBe('billfdp.exe');
  expect(fileName('a/..\\..\\x:y?.txt', 'fil_1')).toBe('_.._x_y_.txt');
  expect(fileName('.bashrc', 'fil_1')).toBe('bashrc');
  expect(fileName('con.txt', 'fil_1')).toBe('_con.txt');
  expect(fileName('a/\u200B', 'fil_1')).toBe('fil_1');
  const long = fileName(`${'a'.repeat(300)}.pdf`, 'fil_1');
  expect(long).toHaveLength(150);
  expect(long.endsWith('.pdf')).toBe(true);
});

test('a path is taken apart at the folder that is open', () => {
  expect(folderOf('a/b/c.md')).toBe('a/b/');
  expect(folderOf('c.md')).toBe('');
  const parts = { folder: 'b/', between: 'c/', name: 'd.md', opens: 'a/b/' };
  expect(split('a/b/c/d.md', 'a/')).toEqual(parts);
  expect(split('a/d.md', 'a/')).toEqual({ folder: '', between: '', name: 'd.md', opens: '' });
});

test('a size is said in the language', () => {
  expect(bytes(0, 'en')).toBe('0 bytes');
  expect(bytes(1, 'en')).toBe('1 byte');
  expect(bytes(1_500_000, 'en')).toBe('1.5 MB');
  expect(bytes(1_500_000, 'de')).toBe('1,5 MB');
});
