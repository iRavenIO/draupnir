import { useTranslation } from 'react-i18next';

import { useBrandName } from '../../shell/Brand';
import { Go, Page } from './shared';

export function SignedOut() {
  const { t } = useTranslation();
  const name = useBrandName();
  return (
    <Page title={t('page.signedOut')} lead={t('common.accountAt', { name })}>
      <p>{t('signedOut.text')}</p>
      <Go main to="/">
        {t('common.signIn')}
      </Go>
    </Page>
  );
}
