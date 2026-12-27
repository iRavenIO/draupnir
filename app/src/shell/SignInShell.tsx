// The frame of the signing-in pages: the card with the logo and the page, and under it, at the foot of
// the window, the language, light or dark, and the links of the installation.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { FootLink, LanguageMenu, ThemeMenu } from './controls';
import { useSession } from './session';
import { SignInCard } from './SignInCard';

export function SignInShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { boot, languages, setLanguage } = useSession();
  const { portal } = boot;
  const links = [
    { url: portal.termsUrl, label: t('common.terms') },
    { url: portal.privacyUrl, label: t('common.privacy') },
    { url: portal.supportUrl, label: t('common.help') },
  ].flatMap(({ url, label }) => (url ? [{ url, label }] : []));
  return (
    <SignInCard
      brand={boot.brand}
      foot={
        <>
          <div className="flex items-center gap-4">
            <LanguageMenu languages={languages} setLanguage={setLanguage} />
            <ThemeMenu words />
          </div>
          {links.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-x-4">
              {links.map(({ url, label }) => (
                <FootLink key={label} href={url}>
                  {label}
                </FootLink>
              ))}
            </div>
          )}
        </>
      }
    >
      {children}
    </SignInCard>
  );
}

/** The words of the owner for the sign-in page, in the language of the page. */
export function OwnWords() {
  const { i18n } = useTranslation();
  const { portal } = useSession().boot;
  const own = (words: Record<string, string>) =>
    words[i18n.language] ?? words[portal.defaultLanguage];
  const title = own(portal.signinTitle);
  const text = own(portal.signinText);
  if (!title && !text) return null;
  return (
    <div className="wrap-anywhere">
      {title && <p>{title}</p>}
      {text && <p>{text}</p>}
    </div>
  );
}
