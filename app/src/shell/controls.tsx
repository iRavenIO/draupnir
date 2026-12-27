// What both frames share: the choice of the theme and the names of the languages.
import { Button, buttonClass, IconButton, Menu } from '@iraven/odin-ui';
import { ChevronDown, Globe, Monitor, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { isThemeChoice, useTheme } from './theme';

const icons = { system: Monitor, light: Sun, dark: Moon };
const names = {
  system: 'common.themeSystem',
  light: 'common.themeLight',
  dark: 'common.themeDark',
};

// A control of the foot: it is there, and it is quiet.
const quiet = 'px-2! font-regular! text-text-muted!';
const sign = 'size-4 shrink-0 text-text-3';

/** `words` says the choice beside its sign, where there is room for it. */
export function ThemeMenu({ words = false }: { words?: boolean }) {
  const { t } = useTranslation();
  const { choice, choose } = useTheme();
  const Icon = icons[choice];
  return (
    <Menu
      trigger={
        words ? (
          <Button
            variant="quiet"
            aria-label={`${t('common.appearance')}: ${t(names[choice])}`}
            icon={<Icon aria-hidden className={sign} />}
            className={quiet}
          >
            {t(names[choice])}
          </Button>
        ) : (
          <IconButton
            variant="quiet"
            label={t('common.appearance')}
            icon={<Icon aria-hidden className="size-4" />}
          />
        )
      }
      items={[
        {
          id: 'theme',
          label: t('common.appearance'),
          value: choice,
          options: [
            { value: 'system', label: t('common.themeSystem') },
            { value: 'light', label: t('common.themeLight') },
            { value: 'dark', label: t('common.themeDark') },
          ],
          onValueChange: (next) => isThemeChoice(next) && choose(next),
        },
      ]}
    />
  );
}

export function LanguageMenu({
  languages,
  setLanguage,
}: {
  languages: string[];
  setLanguage: (code: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const now = languageName(i18n.language);
  return (
    <Menu
      trigger={
        <Button
          variant="quiet"
          aria-label={`${t('common.language')}: ${now}`}
          icon={<Globe aria-hidden className={sign} />}
          className={quiet}
        >
          <span className="flex items-center gap-1">
            {now}
            <ChevronDown aria-hidden className={sign} />
          </span>
        </Button>
      }
      items={[
        {
          id: 'language',
          label: t('common.language'),
          value: i18n.language,
          options: languages.map((code) => ({ value: code, label: languageName(code) })),
          onValueChange: setLanguage,
        },
      ]}
    />
  );
}

/** A page of the installation, in the shape of the controls beside it. */
export function FootLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className={`${buttonClass('quiet')} ${quiet} hover:underline`}>
      {children}
    </a>
  );
}

/** A language in its own words, which the browser knows. */
export function languageName(code: string): string {
  return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
}
