// The frame of the signed-in pages. Narrow screens first.
import { Button, Menu } from '@iraven/odin-ui';
import { ChevronDown, UserRound } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';

import { Stated } from '../pages/signin/shared';
import { appOf, present } from '../router';
import { BrandMark } from './Brand';
import { languageName, ThemeMenu } from './controls';
import { useAsk } from './leave';
import { useSession } from './session';

const SECURITY = '/account/security';
const SAFE = '/safe';
/** Pages in the menu of the person. "My account" is chosen in the header while a person is on them. */
const OF_ACCOUNT = [
  ['/account/keys', 'nav.keys'],
  ['/usage', 'nav.usage'],
  ['/access', 'nav.access'],
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const ask = useAsk();
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const { boot, auth, languages, setLanguage, notSaved, name } = useSession();
  const { portal } = boot;
  const account = appOf(portal) ? '/account/profile' : '/account';
  // A phone has room for the first name only; the rest is still read.
  const [first = '', ...others] = name.split(' ');
  const rest = others.length ? ` ${others.join(' ')}` : '';
  const has = (path: string) => present(portal).some((page) => page.path === path);

  const link = (path: string, label: string) => (
    <Link
      key={path}
      to={path}
      aria-current={
        pathname === path ||
        (path === SAFE && pathname.startsWith(`${SAFE}/`)) ||
        (path === account && OF_ACCOUNT.some(([one]) => one === pathname))
          ? 'page'
          : undefined
      }
      className="inline-flex min-h-control shrink-0 items-center rounded-full px-3 text-text-muted transition-colors duration-fast hover:bg-quiet-hover hover:text-text active:bg-quiet-pressed aria-[current=page]:bg-chosen aria-[current=page]:font-semibold aria-[current=page]:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      {label}
    </Link>
  );
  const support = portal.supportUrl;

  return (
    <div className="flex min-h-dvh min-w-0 flex-col bg-background text-body text-text">
      <a
        href="#main"
        onClick={(event) => {
          // Without an entry in the history: "back" is to lead to the page before, not to this one.
          event.preventDefault();
          main.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:px-3 focus:py-2"
      >
        {t('common.skip')}
      </a>
      <header data-bar className="border-b border-border bg-frame">
        <div className="mx-auto flex w-full max-w-(--width-column) min-w-0 flex-wrap items-center gap-x-2 px-4 pt-2 md:flex-nowrap md:gap-x-5 md:px-5 md:pb-2">
          <BrandMark brand={boot.brand} />
          <span className="grow md:hidden" />
          {/* A phone has no room for three names beside the rest, least of all in German. */}
          <nav
            aria-label={t('common.navigation')}
            className="order-last flex w-full flex-wrap gap-1 pb-2 md:order-none md:w-auto md:grow md:pb-0"
          >
            {link('/', t('nav.home'))}
            {has(SAFE) && link(SAFE, t('nav.safe'))}
            {link(account, t('common.account'))}
            {link(SECURITY, t('nav.security'))}
          </nav>
          <ThemeMenu />
          <Menu
            trigger={
              <Button
                variant="quiet"
                title={name || undefined}
                className="min-w-0 shrink px-1 md:px-3"
              >
                <span className="flex min-w-0 items-center gap-1">
                  {/* As wide without a name as with a usual one, so that the button beside it stays. */}
                  <span className="block w-(--space-8) truncate text-end md:w-auto md:max-w-(--width-field) md:min-w-(--space-8)">
                    {name ? (
                      <bdi>
                        {first}
                        <span className="sr-only md:not-sr-only">{rest}</span>
                      </bdi>
                    ) : (
                      <>
                        <UserRound aria-hidden className="ms-auto size-4 text-text-muted" />
                        <span className="sr-only">{t('common.account')}</span>
                      </>
                    )}
                  </span>
                  <ChevronDown aria-hidden className="size-4 shrink-0 text-text-3" />
                </span>
              </Button>
            }
            items={[
              ...OF_ACCOUNT.filter(([path]) => has(path)).map(([path, word]) => ({
                id: path,
                label: t(word),
                onSelect: () => void navigate(path),
              })),
              {
                id: 'language',
                label: t('common.language'),
                value: i18n.language,
                options: languages.map((code) => ({ value: code, label: languageName(code) })),
                onValueChange: setLanguage,
              },
              ...(support
                ? [
                    {
                      id: 'help',
                      label: t('common.help'),
                      onSelect: () => window.location.assign(support),
                    },
                  ]
                : []),
              {
                id: 'sign-out',
                label: t('common.signOut'),
                onSelect: () => ask(() => void auth.signOut()),
              },
            ]}
          />
        </div>
      </header>
      {/* The page with the field of the language says it there. */}
      {notSaved && pathname !== account && (
        <div className="mx-auto w-full max-w-(--width-column) px-4 pt-4 md:px-5">
          <Stated alert words={t('common.languageNotSaved')} />
        </div>
      )}
      <main
        ref={main}
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-(--width-column) min-w-0 flex-col gap-3 px-4 py-6 md:px-5"
      >
        {children}
      </main>
    </div>
  );
}
