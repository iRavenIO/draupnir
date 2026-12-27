import { expect, test } from 'vitest';

import { merge } from './merge';

const lines = (...all: string[]) => all.join('\n');
const from = lines('a', 'b', 'c', 'd', 'e');

test.each([
  ['a change at each end', lines('A', 'b', 'c', 'd', 'e'), lines('a', 'b', 'c', 'd', 'E')],
  [
    'lines added and lines taken away',
    lines('a', 'x', 'y', 'b', 'c', 'd', 'e'),
    lines('a', 'b', 'c', 'e'),
  ],
])('%s: both are in the text, whoever was first', (_, mine, theirs) => {
  const both = merge(from, mine, theirs)!;
  expect(both).toBe(merge(from, theirs, mine));
  const gone = (text: string) => from.split('\n').filter((one) => !text.split('\n').includes(one));
  for (const text of [mine, theirs]) {
    for (const line of text.split('\n')) {
      if (!from.split('\n').includes(line)) expect(both.split('\n')).toContain(line);
    }
    for (const line of gone(text)) expect(both.split('\n')).not.toContain(line);
  }
});

test('the exact text of a merge', () => {
  expect(merge(from, lines('A', 'b', 'c', 'd', 'e'), lines('a', 'b', 'c', 'e', 'f'))).toBe(
    lines('A', 'b', 'c', 'e', 'f'),
  );
});

test.each([
  ['the same line', lines('a', 'b', 'X', 'd', 'e'), lines('a', 'b', 'Y', 'd', 'e')],
  ['lines beside each other', lines('a', 'X', 'c', 'd', 'e'), lines('a', 'b', 'Y', 'd', 'e')],
  ['one inside the other', lines('A', 'b', 'c', 'd', 'E'), lines('a', 'b', 'Y', 'd', 'e')],
  ['both add at one place', lines(from, 'x'), lines(from, 'y')],
])('%s: nobody but the person can say', (_, mine, theirs) => {
  expect(merge(from, mine, theirs)).toBeUndefined();
  expect(merge(from, theirs, mine)).toBeUndefined();
});

test('the same change twice, and no change at all', () => {
  const next = lines('a', 'b', 'X', 'd', 'e');
  expect(merge(from, next, next)).toBe(next);
  expect(merge(from, next, from)).toBe(next);
  expect(merge(from, from, next)).toBe(next);
  expect(merge('', 'x', '')).toBe('x');
});
