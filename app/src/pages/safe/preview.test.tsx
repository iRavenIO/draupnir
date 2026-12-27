// @vitest-environment jsdom
// A note as it will read. Nothing of it becomes markup, a link or a picture.
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { Preview } from './Preview';

afterEach(cleanup);
const shown = (text: string) => render(<Preview text={text} />).container;

test('headings, lists, quotes, code and emphasis', () => {
  const at = shown(
    [
      '# One',
      '### Two',
      'A **bold** and *soft* word, `a*b*`',
      'on two lines.',
      '- first',
      '- second',
      '',
      '3. counted',
      '',
      '> said',
      '',
      '```js',
      '# no heading',
      '<b>',
      '```',
    ].join('\n'),
  );
  // The page has a heading of its own, and one above the text.
  expect([...at.querySelectorAll('h3, h4, h5')].map((one) => one.tagName)).toEqual(['H3', 'H4']);
  expect(at.querySelector('strong')?.textContent).toBe('bold');
  expect(at.querySelector('em')?.textContent).toBe('soft');
  expect(at.querySelector('code')?.textContent).toBe('a*b*');
  expect([...at.querySelectorAll('ul li')].map((one) => one.textContent)).toEqual([
    'first',
    'second',
  ]);
  expect(at.querySelector('ol li')?.getAttribute('value')).toBe('3');
  expect(at.querySelector('blockquote')?.textContent).toBe('said');
  expect(at.querySelector('pre')?.textContent).toBe('# no heading\n<b>');
});

test('no markup, no link, no picture; where a link leads is written out', () => {
  const at = shown(
    [
      '<img src=x onerror="alert(1)"><script>alert(1)</script>',
      '[your bank](https://evil.example/?q=1)',
      '![](https://evil.example/pixel.png) ![seen](https://evil.example/pixel.png)',
      '[run](javascript:alert(1))',
      '<https://evil.example> [[other note]] <iframe src="//evil.example"></iframe>',
      '[ref]: https://evil.example',
    ].join('\n\n'),
  );
  expect(at.querySelectorAll('a, img, script, iframe, [href], [src], [style]')).toHaveLength(0);
  expect(at.textContent).toContain('your bank (https://evil.example/?q=1)');
  expect(at.textContent).toContain('seen (https://evil.example/pixel.png)');
  expect(at.textContent).toContain('<script>alert(1)</script>');
  expect(at.textContent).toContain('[[other note]]');
});

test('hidden signs are written out, each part has its own direction', () => {
  const at = shown('a \u202Eb\n\nسلام\n\n- دو');
  expect(at.textContent).toContain('a [U+202E]b');
  for (const part of at.querySelectorAll('p, li')) expect(part.getAttribute('dir')).toBe('auto');
  expect(at.querySelectorAll('p, li')).toHaveLength(3);
});

test('a note made to be slow or endless is cut, and the page says so', () => {
  for (const text of [
    'a\n\n'.repeat(5_000),
    '*'.repeat(200_000),
    '['.repeat(200_000),
    '![a]('.repeat(40_000),
    '`a'.repeat(100_000),
  ]) {
    const at = shown(text);
    expect(at.querySelectorAll('*').length).toBeLessThan(12_000);
    cleanup();
  }
  expect(shown('a\n\n'.repeat(5_000)).textContent).toContain('safe.note.endsHere');
});
