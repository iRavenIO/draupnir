// Shown at /account where the portal stands beside an app of its own: one way into the app, and the account behind links.
import { buttonClass, Link } from '@iraven/odin-ui';
import { useTranslation } from 'react-i18next';
import { Link as To } from 'react-router';

import { useBrandName } from '../shell/Brand';
import { Sheet } from './account/Line';

export function Welcome({ app }: { app: string }) {
  const { t } = useTranslation();
  const name = useBrandName();
  const inside = (path: string, words: string) => (
    <Link asChild className="-my-3 inline-flex min-h-control items-center">
      <To to={path}>{words}</To>
    </Link>
  );
  return (
    <Sheet narrow title={t('account.welcome.title', { name })} text={t('account.welcome.text')}>
      <a href={app} className={buttonClass('primary')}>
        {t('account.welcome.open', { name })}
      </a>
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        {inside('/account/profile', t('nav.profile'))}
        {inside('/account/security', t('nav.security'))}
      </div>
    </Sheet>
  );
}
