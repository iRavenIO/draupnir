// @vitest-environment jsdom
// The mail templates, filled as Odin's mail service fills them (odin, internal/mail/template.go).
import { brandTokens } from '@iraven/odin-ui';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

import { answer, build, pick } from '../../scripts/build-mail.mjs';

const folder = resolve('mail');
const languages = ['en', 'nl', 'de'] as const;
const sample: Record<string, Record<string, string>> = JSON.parse(
  readFileSync(join(folder, 'sample.json'), 'utf8'),
);
const what: Record<string, Record<string, string>> = JSON.parse(
  readFileSync(join(folder, 'what.json'), 'utf8'),
);

// What must appear and what the sender gives beside the brand.
const MAILS: Record<string, { required: string; sent: string[] }> = {
  signin_code: { required: 'code', sent: ['code', 'client_name'] },
  verify_email: { required: 'link', sent: ['link'] },
  reset_password: { required: 'link', sent: ['link'] },
  account_changed: { required: 'what', sent: ['what'] },
  invite_user: { required: 'link', sent: ['link'] },
  access_request: { required: 'link', sent: ['link'] },
};
const BRAND = ['brand_name', 'brand_logo_url', 'brand_logo_dark_url', 'brand_color', 'base_url'];
// Every `what` that heimdall sends (its internal/auth).
const WHAT = [
  'password',
  'email',
  'passkey_added',
  'passkey_removed',
  'totp_added',
  'totp_removed',
  'identity_added',
  'identity_removed',
  'key_added',
  'key_removed',
  'account_deleted',
  'signin_attempt',
];

const VARIABLE = /\{\{([A-Za-z0-9_]+)\}\}/g;
// As Go's html.EscapeString.
const escape = (value: string) => value.replace(/[<>&'"]/g, (one) => `&#${one.charCodeAt(0)};`);
const fill = (text: string, values: Record<string, string>, as = (value: string) => value) =>
  text.replace(VARIABLE, (_, name: string) => as(values[name] ?? ''));
const render = (language: string, mail: string, values: Record<string, string>) => {
  const template = answer(folder, language, mail);
  return {
    subject: fill(template.subject, values).replace(/\p{Cc}|\u2028|\u2029/gu, ''),
    html: fill(template.html, values, escape),
    text: fill(template.text, values),
  };
};
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const words = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

test('there are the six mails in the three languages and no other file', () => {
  for (const language of languages) {
    expect(readdirSync(join(folder, language)).sort()).toEqual(
      Object.keys(MAILS)
        .flatMap((mail) => [`${mail}.html`, `${mail}.txt`])
        .sort(),
    );
  }
});

describe.each(languages)('%s', (language) => {
  test.each(Object.keys(MAILS))('%s', (mail) => {
    const { required, sent } = MAILS[mail]!;
    const template = answer(folder, language, mail);

    expect(template.html).toContain(`{{${required}}}`);
    expect(template.text).toContain(`{{${required}}}`);
    const used = [template.subject, template.html, template.text].flatMap((part) =>
      [...part.matchAll(VARIABLE)].map((one) => one[1]!),
    );
    expect(used.filter((name) => ![...sent, ...BRAND].includes(name))).toEqual([]);
    // Nothing that looks like a variable and is none, and no logic.
    expect(`${template.subject}${template.html}${template.text}`.replace(VARIABLE, '')).not.toMatch(
      /\{\{|\}\}/,
    );
    expect(template.subject).not.toMatch(/[\r\n]/);

    // Nothing runs, nothing is fetched but the logo, nothing is filled in.
    expect(template.html).not.toMatch(
      /<(script|form|input|button|iframe|object|link|base)\b|\son\w+=|@import|url\(|https?:\/\//i,
    );
    const page = parse(template.html);
    expect([...page.querySelectorAll('[src]')].map((one) => one.getAttribute('src'))).toEqual([
      '{{brand_logo_url}}',
      '{{brand_logo_dark_url}}',
    ]);
    for (const link of page.querySelectorAll('a')) {
      expect(link.getAttribute('href')).toBe('{{link}}');
    }
    if (required === 'link') {
      // The address is shown as text beside the button.
      expect([...page.querySelectorAll('a')].map((one) => one.textContent)).toContain('{{link}}');
      expect(template.html).toContain('{{brand_color}}');
      // Where no brand colour is taken, the default of the design system shows.
      const line = page.querySelector('td.b')?.getAttribute('style');
      expect(line).toContain(brandTokens('').light['--color-primary-on-surface']);
    }

    // For a screen reader.
    expect(page.documentElement.lang).toBe(language);
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.title).toBe(template.subject);
    for (const table of page.querySelectorAll('table')) {
      expect(table.getAttribute('role')).toBe('presentation');
    }

    // The same content as the text file.
    const all = words(page.body.textContent);
    for (const paragraph of template.text.split('\n')) {
      if (paragraph) expect(all).toContain(paragraph.replace(/:$/, ''));
    }

    // Nothing asks for a secret, and one who did not ask is told what to do.
    const ignore = { en: /ignore/, nl: /negeer|negeren/, de: /ignorieren/ }[language];
    expect(template.text).toMatch(ignore);

    // A value with markup stays text, also in an attribute.
    const bad = `"><script>alert(1)</script><a href='x'>{{code}}`;
    const hostile = Object.fromEntries([...sent, ...BRAND].map((name) => [name, bad]));
    const made = render(language, mail, hostile);
    const shown = parse(made.html);
    expect(shown.querySelectorAll('script, iframe, form')).toHaveLength(0);
    expect(shown.querySelectorAll('a')).toHaveLength(page.querySelectorAll('a').length);
    expect(shown.body.textContent).toContain(bad);

    // With the sample every variable is filled, and the whole stays small.
    const filled = render(language, mail, sample[mail]!);
    expect(`${filled.subject}${filled.html}${filled.text}`).not.toContain('{{');
    expect(filled.text).toContain(sample[mail]![required]);
    expect(Buffer.byteLength(JSON.stringify(filled))).toBeLessThan(16 * 1024);
  });

  test('every change that heimdall names has a sentence, and reads without one too', () => {
    expect(Object.keys(what[language]!)).toEqual(WHAT);
    for (const one of WHAT) {
      const sentence = what[language]![one]!;
      expect(sentence).toMatch(/^\p{Lu}.*\.$/u);
      const brand = sample['account_changed']!;
      // With the mail service's words, and as it is today.
      for (const value of [sentence, one]) {
        const made = render(language, 'account_changed', { ...brand, what: value });
        expect(made.text).toContain(value);
        expect(words(parse(made.html).body.textContent)).toContain(value);
      }
    }
  });
});

test('the colours of the text can be read, in the light and in the dark', () => {
  const colors: Record<string, Record<string, string>> = JSON.parse(
    readFileSync(join(folder, 'colors.json'), 'utf8'),
  );
  const themes = Object.values(colors);
  expect(themes).toHaveLength(2);
  for (const { text, muted, link, mark, card, background } of themes) {
    for (const one of [text!, muted!, link!]) {
      for (const ground of [card!, background!]) {
        expect(contrast(one, ground)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(mark!, card!)).toBeGreaterThanOrEqual(3);
  }
  const htmls = languages.flatMap((language) =>
    Object.keys(MAILS).map((mail) => answer(folder, language, mail).html),
  );
  // No other colour is used for text, and none at all that has no name.
  const text = htmls.flatMap((html) =>
    [...html.matchAll(/(?<![-\w])color:\s*(#\w{6})/g)].map((one) => one[1]),
  );
  expect([...new Set(text)].sort()).toEqual(
    themes.flatMap((theme) => [theme['text'], theme['muted'], theme['link']]).sort(),
  );
  const used = htmls.flatMap(
    (html) => html.match(/(?<!&)#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(/gi) ?? [],
  );
  expect([...new Set(used)].sort()).toEqual(themes.flatMap((one) => Object.values(one)).sort());

  // A mail program reads no tokens, so their values are written out. Here they are held to them.
  const tokens = readFileSync(resolve('node_modules/@iraven/odin-ui/src/tokens.css'), 'utf8');
  for (const [at, theme] of ['light', 'dark'].entries()) {
    for (const [name, value] of Object.entries(colors[theme]!)) {
      const token = { muted: `text-${name}`, mark: 'primary-on-surface' }[name] ?? name;
      const values = [...tokens.matchAll(new RegExp(`--color-${token}: (#\\w{6});`, 'g'))];
      expect([theme, name, value]).toEqual([theme, name, values[at]?.[1]]);
    }
  }
});

describe('what the container serves', () => {
  const out = mkdtempSync(join(tmpdir(), 'mail-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  test('one file for each mail and language, with an ETag that follows the content', () => {
    const index = build(folder, out);
    for (const mail of Object.keys(MAILS)) {
      for (const language of languages) {
        const file = JSON.parse(readFileSync(join(out, mail, `${language}.json`), 'utf8'));
        expect(Object.keys(file)).toEqual(
          mail === 'account_changed'
            ? ['subject', 'html', 'text', 'words']
            : ['subject', 'html', 'text'],
        );
        if (mail === 'account_changed') expect(file.words).toEqual({ what: what[language] });
        expect(file.text).not.toMatch(/^Subject:/);
        expect(index.etags[mail]![language]).toMatch(/^"[0-9a-f]{64}"$/);
      }
    }
    expect(new Set(Object.values(index.etags).flatMap(Object.values)).size).toBe(18);
    expect(build(folder, out)).toEqual(index);
  });

  test('the language falls back to the default', () => {
    const index = build(folder, out);
    expect(pick(index, 'signin_code', 'de-CH')).toBe('de');
    expect(pick(index, 'signin_code', 'NL')).toBe('nl');
    for (const tag of ['fr', '', undefined, '../en', '__proto__']) {
      expect(pick(index, 'signin_code', tag)).toBe('en');
    }
  });
});
