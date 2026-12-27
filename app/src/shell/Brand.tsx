// The mark of the installation: the customer's logo, for light and for dark, else Odin's.
import { Logo } from '@iraven/odin-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Brand } from '../boot/publicSettings';
import { useSession } from './session';

/** The name of the installation, as every page says it. */
export function useBrandName(): string {
  const { t } = useTranslation();
  return useSession().boot.brand.name || t('app.name');
}

// Below the title of a page, which is 27; made of the sizes that have a name.
const nameClass =
  'sr-only font-display font-bold [font-size:calc(var(--space-4)+var(--space-half))] [line-height:var(--space-5)]';
// A word is drawn lower than a mark.
const word = 'h-auto! max-h-[calc(var(--space-5)-var(--space-half))] object-contain';

/** The mark with the name, for the bar at the top. The page does not wait for it: its place is kept. */
export function BrandMark({ brand }: { brand: Brand }) {
  const { t } = useTranslation();
  const [wide, setWide] = useState(brand.wide);
  useEffect(() => {
    let here = true;
    void brand.sized?.then((one) => here && setWide(one));
    return () => void (here = false);
  }, [brand]);
  return (
    <span className="flex min-h-(--space-6) shrink-0 items-center gap-2 [--control-height:var(--space-6)]">
      <Logo
        src={brand.logo}
        srcDark={brand.logoDark}
        small
        className={wide ? word : 'min-w-(--space-6) object-contain'}
      />
      {/* On a phone the mark stands alone, and a logo that is a word says the name itself. It is still read. */}
      <span className={wide ? nameClass : `${nameClass} md:not-sr-only`}>
        {brand.name || t('app.name')}
      </span>
    </span>
  );
}
