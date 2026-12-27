// The order of the start: the public settings, the brand and the words, then the first page.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';

import { App } from '../App';
import { createAuth } from '../auth/oidc';
import { showBrand } from './brand';
import { createMemory } from '../pages/signin/memory';
import { CardToCome, headClass, SignInCard, Title } from '../shell/SignInCard';
import { showTheme } from '../shell/theme';
import { startPreview } from './preview';
import { choose, createI18n, LANGUAGE_KEY, loadLanguage, offered } from './language';
import { logoSize, showMarks } from './marks';
import { loadBoot } from './publicSettings';
import { pages } from '../router';

const LOGO_WAIT_MS = 1000;

export async function start(
  element: HTMLElement,
  {
    go = (url: string) => window.location.assign(url),
    // The end of a sign-in replaces the page, so that "back" does not return to it.
    leave = (url: string) => window.location.replace(url),
  } = {},
) {
  // The preview of a section asks nothing and keeps nothing, so none of the start is for it.
  if (window.location.pathname === '/_preview/section') return startPreview(element);
  // First of all: a token in the address is gone before anything is asked for.
  const memory = createMemory(leave);
  showTheme();
  const boot = await loadBoot();
  if (boot.brand.color) showBrand(boot.brand.color);
  showMarks(boot.brand);
  const sized = logoSize(boot.brand);
  boot.brand.sized = sized;
  const i18n = createI18n();
  await loadLanguage(
    i18n,
    choose({
      own: window.localStorage.getItem(LANGUAGE_KEY) ?? undefined,
      browser: navigator.languages,
      offered: offered(boot.portal.languages),
      fallback: boot.portal.defaultLanguage,
    }),
  );
  document.title = boot.brand.name || i18n.t('app.name');
  const root = createRoot(element);
  root.render(<CardToCome label={i18n.t('common.loading')} />);
  // The card waits a moment for the logo, so that the title does not move when it comes. After that it keeps
  // the logo's place free. No other page waits: a logo may hang for ever.
  const { pathname } = window.location;
  if (boot.state !== 'installed' || pages.some((one) => one.signIn && one.path === pathname)) {
    const late = new Promise<undefined>((end) => setTimeout(() => end(undefined), LOGO_WAIT_MS));
    const wide = await Promise.race([sized, late]);
    if (wide !== undefined) boot.brand.wide = wide;
  }
  // In another page's frame a press could be led astray. Only the preview of the safe is framed, and it has left above.
  if (window.self !== window.top) {
    root.render(
      <I18nextProvider i18n={i18n}>
        <SignInCard brand={boot.brand}>
          <div role="alert" className={headClass}>
            <Title>{i18n.t('common.framed')}</Title>
            <p className="text-text-muted">{i18n.t('page.framedText')}</p>
          </div>
          {/* To read and to copy. Without its query, in which there may be a secret. */}
          <p dir="ltr" className="font-mono text-body wrap-anywhere text-text-muted select-all">
            {window.location.origin + window.location.pathname}
          </p>
        </SignInCard>
      </I18nextProvider>,
    );
    return root;
  }
  root.render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App
          boot={boot}
          auth={boot.state === 'fresh' ? undefined : createAuth({ go })}
          go={go}
          memory={memory}
        />
      </I18nextProvider>
    </StrictMode>,
  );
  return root;
}
