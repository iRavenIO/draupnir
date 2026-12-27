// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { expect, test } from 'vitest';

import { choose, LANGUAGE_KEY, offered, present } from './boot/language';
import { portal } from './mocks/app';
import { keepSession } from './mocks/fake';

const app = portal();
const title = (name: string) => screen.findByRole('heading', { level: 1, name });

test('Language_Order', async () => {
  const all = { offered: ['en', 'nl', 'de'], fallback: 'nl' };
  expect(choose({ ...all, own: 'de', browser: ['nl'] })).toBe('de');
  expect(choose({ ...all, own: undefined, browser: ['fr-FR', 'de-AT', 'en'] })).toBe('de');
  expect(choose({ ...all, own: 'fr', browser: ['en-US'] })).toBe('en');
  expect(choose({ ...all, own: undefined, browser: ['fr'] })).toBe('nl');

  // The default.
  app.setBrowser(['fr']);
  app.settings({ default_language: 'nl' });
  await app.open('/signed-out');
  await title('Je bent uitgelogd');
  expect(document.documentElement.lang).toBe('nl');
  // The browser before the default.
  app.setBrowser(['de-DE']);
  await app.open('/signed-out');
  await title('Sie sind abgemeldet');
  // The kept choice before the browser.
  window.localStorage.setItem(LANGUAGE_KEY, 'en');
  await app.open('/signed-out');
  await title('You are signed out');
  // The profile before all.
  app.answers.me = () => HttpResponse.json({ locale: 'nl' });
  keepSession();
  await app.open('/account');
  await title('Profiel');

  // Signed in, a change goes to the profile and not to the browser.
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Mijn account' }));
  await user.click(await screen.findByRole('menuitemradio', { name: 'Deutsch' }));
  await title('Profil');
  await waitFor(() => expect(app.saved).toEqual([{ locale: 'de' }]));
  expect(window.localStorage.getItem(LANGUAGE_KEY)).toBe('en');

  // Signed out, it stays in the browser.
  window.sessionStorage.clear();
  await app.open('/signed-out');
  await user.click(await screen.findByRole('button', { name: /^Language: / }));
  await user.click(await screen.findByRole('menuitemradio', { name: 'Nederlands' }));
  await title('Je bent uitgelogd');
  expect(window.localStorage.getItem(LANGUAGE_KEY)).toBe('nl');
});

test('Language_OnlyOfferedAndPresent', async () => {
  expect([...present].sort()).toEqual(['de', 'en', 'nl']);
  expect(offered(['de', 'fr'])).toEqual(['de']);
  expect(offered(['fr'])).toEqual(['en']);

  // Dutch is present but not offered; French is offered but not present.
  app.settings({ languages: ['de', 'fr', 'en'], default_language: 'fr' });
  app.setBrowser(['nl', 'fr']);
  window.localStorage.setItem(LANGUAGE_KEY, 'nl');
  app.answers.me = () => HttpResponse.json({ locale: 'fr' });
  keepSession();
  await app.open('/account');
  await title('Profile');
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'My account' }));
  const group = await screen.findByRole('group', { name: 'Language' });
  const items = within(group).getAllByRole('menuitemradio');
  expect(items.map((item) => item.textContent)).toEqual(['Deutsch', 'English']);
});
