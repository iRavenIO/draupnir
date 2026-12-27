// The card that everything before a sign-in stands on: the mark, then one question or one sentence.
// Its top never moves, so that the logo and the title stay where they are when the question changes. What
// belongs to the page and not to the question is at the foot of the window.
import { Logo } from '@iraven/odin-ui';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { Brand } from '../boot/publicSettings';

// A logo is as high as it is drawn, up to 54, and never wider than 112: so a mark and a wide logo both begin
// at the padding of the card, and a logo with a word in it is no louder than the title. The sizes of the
// design's page have no name in tokens.css and are made of those that have.
const mark =
  'h-auto! max-h-[calc(var(--space-7)+var(--space-1)+var(--space-half))] max-w-[calc(var(--space-8)+var(--space-7))]!';
// The place of a logo that has not come yet, as high as one can be.
const kept = 'h-[calc(var(--space-7)+var(--space-1)+var(--space-half))]';
// A word is drawn lower, so that it is clearly smaller than the title, which says the name again.
const word = 'h-auto! max-h-[calc(var(--space-5)-var(--space-half))] max-w-full!';
// `text-field` of the package makes a colour and no size, so the size is set here.
const typed =
  '[&_input]:[font-size:var(--space-4)] [&_input]:[line-height:var(--text-lead--line-height)]';

/** The title on the card: the letters stand a little closer than the font sets them, as they are drawn. */
const titleClass =
  'hyphens-manual font-display text-page font-bold [letter-spacing:calc(var(--text-page)*-0.015)]';

const ground =
  'grid min-h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] justify-items-center gap-5 bg-background px-5 pt-8 md:pt-[calc(var(--space-8)+var(--space-6))] pb-6 text-body text-text antialiased';
const card =
  'flex w-full max-w-(--width-drawer) min-w-0 flex-col gap-4 rounded-dialog border border-border bg-card p-6 [--ground:var(--color-card)]';

/** The title and the line under it. */
export const headClass = 'flex min-w-0 flex-col gap-2 wrap-anywhere hyphens-auto';

// Letters of a word that the narrowest card holds in the size of a title, and in the next smaller size.
const FITS = 17;
const FITS_SMALL = 22;

/**
 * The words of a title, broken between the words. With a longer word the title is a size smaller; a word
 * that is still too long ends in three dots, as it would else be cut in two. It is still read whole.
 */
export function Title({ children }: { children: string }) {
  const words = children.split(' ');
  const longest = Math.max(...words.map((word) => word.length));
  return (
    <h1
      tabIndex={-1}
      className={`wrap-break-word outline-none ${longest > FITS ? `${titleClass} text-name!` : titleClass}`}
    >
      {longest > FITS_SMALL
        ? words.map((word, index) => (
            <Fragment key={index}>
              {index > 0 && ' '}
              {word.length > FITS_SMALL ? (
                <span title={word} className="inline-block max-w-full truncate align-bottom">
                  {word}
                </span>
              ) : (
                word
              )}
            </Fragment>
          ))
        : children}
    </h1>
  );
}

export function SignInCard({
  brand,
  foot,
  children,
}: {
  brand: Brand;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div data-card-page className={ground}>
      <main className={`${card} ${typed}`}>
        <span
          className={`flex min-w-0 items-start ${brand.wide ? 'pb-2' : brand.logo && brand.wide === undefined ? kept : ''}`}
        >
          <Logo
            src={brand.logo}
            srcDark={brand.logoDark}
            label={brand.name || t('app.name')}
            className={brand.wide ? word : mark}
          />
        </span>
        {children}
      </main>
      {foot && (
        <footer className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 self-end text-text-muted md:pointer-fine:[--control-height:var(--space-6)]">
          {foot}
        </footer>
      )}
    </div>
  );
}

/** The card before the logo has its size: the places of the logo, of the title and of the first lines. */
export function CardToCome({ label }: { label: string }) {
  const bar = 'rounded-badge bg-border';
  return (
    <div role="status" className={ground}>
      <span className="sr-only">{label}</span>
      <div aria-hidden className={card}>
        <div className="flex animate-wait flex-col gap-4">
          <span className={`size-8 ${bar}`} />
          <span className={`h-5 w-2/3 ${bar}`} />
          <span className={`h-3 w-full ${bar}`} />
          <span className={`h-control w-full ${bar}`} />
        </div>
      </div>
    </div>
  );
}
