// The theme: the console's key, so that one choice holds for the whole installation.
import type { Theme } from '@iraven/odin-ui';
import { useEffect, useState, useSyncExternalStore } from 'react';

export const THEME_KEY = 'odin.theme';

/** What a person can choose. "system" follows the computer, also when it changes while the page is open. */
export const themeChoices = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof themeChoices)[number];

export const isThemeChoice = (value: unknown): value is ThemeChoice =>
  themeChoices.some((one) => one === value);

function kept(): ThemeChoice {
  const value = window.localStorage.getItem(THEME_KEY);
  return isThemeChoice(value) ? value : 'system';
}

const dark = () => window.matchMedia?.('(prefers-color-scheme: dark)');
const systemIsDark = () => dark()?.matches ?? false;
function onSystemChange(tell: () => void) {
  const query = dark();
  query?.addEventListener('change', tell);
  return () => query?.removeEventListener('change', tell);
}

const themeOf = (choice: ThemeChoice, system: boolean): Theme =>
  choice === 'system' ? (system ? 'dark' : 'light') : choice;
const show = (theme: Theme) => {
  document.documentElement.dataset['theme'] = theme;
};

/** Before the first page is drawn, so that none is seen in the other theme for a moment. */
export const showTheme = () => show(themeOf(kept(), systemIsDark()));

/** The theme of the page: the user's last choice of this browser, else the system's. */
export function useTheme() {
  const [choice, setChoice] = useState(kept);
  const system = useSyncExternalStore(onSystemChange, systemIsDark);
  const theme = themeOf(choice, system);
  useEffect(() => show(theme), [theme]);
  const choose = (next: ThemeChoice) => {
    window.localStorage.setItem(THEME_KEY, next);
    setChoice(next);
  };
  return { choice, theme, choose };
}
