// What stands at an address where there is nothing.
import { buttonClass } from '@iraven/odin-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { Page } from './signin/shared';

export function NotFound({ onCard = false }: { onCard?: boolean }) {
  const { t } = useTranslation();
  const title = t('page.notFoundTitle');
  const text = <p>{t('page.notFoundText')}</p>;
  const start = (
    <Link to="/" className={buttonClass('primary')}>
      {t('page.toStart')}
    </Link>
  );
  if (onCard) {
    return (
      <Page title={title}>
        {text}
        {start}
      </Page>
    );
  }
  return (
    <>
      <h1 className="font-display text-page font-bold">{title}</h1>
      {text}
      <div>{start}</div>
    </>
  );
}
