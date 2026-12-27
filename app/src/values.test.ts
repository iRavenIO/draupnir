import { expect, test } from 'vitest';

import { numberOf, numberText } from './pages/safe/values';

test.each([
  ['en', '1,234', 1234],
  ['en', '1,234.5', 1234.5],
  ['en', '1234.5', 1234.5],
  ['en', '-0.5', -0.5],
  ['en', '1,23', undefined],
  ['en', '1.234,5', undefined],
  ['en', '12,34,567', undefined],
  ['en', '0,234', undefined],
  ['de', '1,234', 1.234],
  ['de', '1.234', 1234],
  ['de', '1.234,5', 1234.5],
  ['de', '1234,5', 1234.5],
  ['de', '1.5', undefined],
  ['de', '1,234.5', undefined],
  ['nl', '1.234.567,25', 1234567.25],
  ['nl', ',5', 0.5],
  ['nl', '1234.5', undefined],
])('a number typed in %s: %s', (language, typed, number) => {
  expect(numberOf(typed, false, true, language)).toBe(number);
});

test.each([
  ['en', 'en-GB'],
  ['de', 'de-DE'],
  ['nl', 'nl-NL'],
])('what the list and the field show in %s is read as the same number', (language, shown) => {
  for (const n of [0, -12.5, 1234, 1234567.89, 0.12345]) {
    const list = n.toLocaleString(shown, { maximumFractionDigits: 20 });
    expect(numberOf(list, false, true, language)).toBe(n);
    expect(numberOf(numberText(n, false, language), false, true, language)).toBe(n);
  }
  for (const cents of [5, 123456, -100]) {
    const list = (cents / 100).toLocaleString(shown, { minimumFractionDigits: 2 });
    expect(numberOf(list, true, true, language)).toBe(cents);
    expect(numberOf(numberText(cents, true, language), true, true, language)).toBe(cents);
  }
});
