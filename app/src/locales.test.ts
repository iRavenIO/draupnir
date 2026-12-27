import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { differences } from '../../scripts/check-locales.mjs';

test('Locales_EveryKeyInEveryLanguage', () => {
  expect(differences(join(import.meta.dirname, '../../locales'))).toEqual([]);

  const folder = mkdtempSync(join(tmpdir(), 'locales-'));
  try {
    writeFileSync(join(folder, 'en.json'), '{"a":{"b":"B","c":"C"}}');
    writeFileSync(join(folder, 'nl.json'), '{"a":{"b":" "},"d":"D"}');
    expect(differences(folder)).toEqual([
      'nl.json: lacks a.c',
      'nl.json: a.b has no word',
      'nl.json: d is not in en.json',
    ]);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
