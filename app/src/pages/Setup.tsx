import { useTranslation } from 'react-i18next';

import type { Brand } from '../boot/publicSettings';
import { headClass, SignInCard, Title } from '../shell/SignInCard';
import { useTheme } from '../shell/theme';

export function SetupPage({ brand }: { brand: Brand }) {
  const { t } = useTranslation();
  useTheme();
  return (
    <SignInCard brand={brand}>
      <div className={headClass}>
        <Title>{t('page.setupTitle')}</Title>
        <p className="text-text-muted">{t('page.setupText')}</p>
      </div>
      <p className="mt-2">{t('page.setupNext')}</p>
    </SignInCard>
  );
}
