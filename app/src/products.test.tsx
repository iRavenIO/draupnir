// @vitest-environment jsdom
// What a product that is off leaves out of the portal: no link, no request, no empty part.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';

import { portal } from './mocks/app';
import { at, keepSession } from './mocks/fake';

const app = portal();

const ALL = ['heimdall', 'odin', 'huginn', 'saga', 'muninn', 'yggdrasil', 'draupnir'];

/** An installation that says which products are on; the server of a product that is off fails. */
function installation(products: unknown, off: string[] = []) {
  const reached: string[] = [];
  app.answers.install = () => HttpResponse.json({ state: 'installed', version: '1', products });
  app.server.use(
    ...off.map((product) =>
      http.all(at(`/${product}/*`), ({ request }) => {
        reached.push(new URL(request.url).pathname);
        return HttpResponse.error();
      }),
    ),
    http.get(at('/heimdall/v1/me/keys'), () => HttpResponse.json({ keys: [] })),
  );
  return reached;
}

async function open(path: string) {
  keepSession();
  await app.open(path);
  return (await screen.findByRole('heading', { level: 1 })).textContent;
}

/** Every name in the navigation and in the menu of the person. */
async function offered(): Promise<string[]> {
  const links = screen
    .queryAllByRole('navigation')
    .flatMap((nav) => within(nav).queryAllByRole('link'))
    .map((link) => link.textContent);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'My account' }));
  const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
  await user.keyboard('{Escape}');
  return [...links, ...items];
}

const PARTS = [
  { product: 'muninn', label: 'My files', path: '/safe' },
  { product: 'muninn', label: 'My files', path: '/safe/notes' },
  { product: 'muninn', label: 'Who saw my data', path: '/access' },
  { product: 'huginn', label: 'My usage', path: '/usage' },
];

describe.each(['muninn', 'huginn', 'saga'])('%s off', (product) => {
  const gone = PARTS.filter((part) => part.product === product);
  const stays = PARTS.filter((part) => part.product !== product);
  const without = () =>
    installation(
      ALL.filter((one) => one !== product),
      [product],
    );

  test('no link to its pages, and nothing asks it', async () => {
    const reached = without();
    for (const path of ['/', '/account', '/account/security', '/account/keys']) {
      await open(path);
      const shown = await offered();
      for (const { label } of gone) expect(shown).not.toContain(label);
      for (const { label } of stays) expect(shown).toContain(label);
    }
    await screen.findByText('No key yet.');
    expect(document.body.textContent!.includes('/huginn/')).toBe(product !== 'huginn');
    expect(reached).toEqual([]);
  });

  test('a typed address of its pages is not found', async () => {
    const reached = without();
    for (const { path } of gone) expect(await open(path)).toBe('Page not found');
    expect(reached).toEqual([]);
  });
});

test('with all on every part is there', async () => {
  installation(ALL);
  await open('/account/keys');
  const shown = await offered();
  for (const { label } of PARTS) expect(shown).toContain(label);
  await screen.findByText(/\/huginn\/v1\/models/, { selector: 'pre' });
  for (const { path } of PARTS) expect(await open(path)).not.toBe('Page not found');
});

test.each<[string, () => Response]>([
  ['has no list', () => HttpResponse.json({ state: 'installed', version: '1' })],
  ['does not answer', () => HttpResponse.error()],
  ['fails', () => HttpResponse.json({}, { status: 503 })],
])('everything is on when the installation %s', async (_, answer) => {
  app.answers.install = answer;
  await open('/account');
  await waitFor(async () => expect(await offered()).toContain('My files'));
  expect(await offered()).toEqual(expect.arrayContaining(PARTS.map((part) => part.label)));
});

test.each([
  ['huginn', 'Call models'],
  ['muninn', 'Use your own data'],
  ['saga', 'Send records of calls'],
])('with %s off a new key is not offered "%s"', async (product, label) => {
  installation(
    ALL.filter((one) => one !== product),
    [product],
  );
  await open('/account/keys');
  await screen.findByLabelText('Name of the key');
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  expect(screen.queryByRole('checkbox', { name: label })).toBeNull();
});
