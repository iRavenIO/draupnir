// Fails when a language lacks a key of English, has one English lacks, or has an empty word.
// English is complete by definition.
// Usage: node scripts/check-locales.mjs [folder]   (default: locales)
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function words(value, prefix = '', result = new Map()) {
  for (const [name, one] of Object.entries(value)) {
    if (typeof one === 'object' && one !== null) words(one, `${prefix}${name}.`, result);
    else result.set(prefix + name, one);
  }
  return result;
}

export function differences(folder) {
  const read = (file) => words(JSON.parse(readFileSync(join(folder, file), 'utf8')));
  const english = read('en.json');
  const found = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.json'))) {
    const language = read(file);
    for (const key of english.keys()) if (!language.has(key)) found.push(`${file}: lacks ${key}`);
    for (const [key, word] of language) {
      if (!english.has(key)) found.push(`${file}: ${key} is not in en.json`);
      if (typeof word !== 'string' || !word.trim()) found.push(`${file}: ${key} has no word`);
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? fileURLToPath(new URL('../locales', import.meta.url)));
  const found = differences(folder);
  if (found.length) {
    console.error(`check-locales:\n${found.join('\n')}`);
    process.exitCode = 1;
  } else console.log('check-locales: passed');
}
