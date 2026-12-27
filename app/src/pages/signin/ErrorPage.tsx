import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useBrandName } from '../../shell/Brand';
import { Codes, formClass, Go, Page, Stated } from './shared';
import { isId } from './transaction';

// The codes that can end a sign-in, and `access_denied` of OAuth. Anything else in
// the address gets a general sentence and is not shown.
export const KNOWN = [
  'access_denied',
  'cache_unavailable',
  'direct_signin_not_allowed',
  'domain_not_allowed',
  'email_not_verified',
  'email_taken',
  'forbidden',
  'internal_error',
  'invalid_credentials',
  'invalid_grant',
  'invalid_request',
  'not_installed',
  'provider_unavailable',
  'queue_unavailable',
  'rate_limited',
  'registration_closed',
  'second_factor_required',
  'store_unavailable',
  'transaction_expired',
  'version_conflict',
];

export function ErrorPage() {
  const { t } = useTranslation();
  const name = useBrandName();
  const [search] = useSearchParams();
  const code = KNOWN.find((one) => one === search.get('code'));
  const txn = search.get('txn');
  const again = isId(txn) && code !== 'transaction_expired';
  return (
    <Page title={t('page.error')} lead={t('common.accountAt', { name })}>
      <div className={formClass}>
        <Stated words={t(code ? `errors.${code}` : 'errors.unknown')}>
          {t('errors.nothingChanged')}
        </Stated>
        {code && <Codes code={code} />}
      </div>
      <Go main to={again ? `/signin?txn=${txn}` : '/'}>
        {t(again ? 'common.backToSignIn' : 'errors.startAgain')}
      </Go>
    </Page>
  );
}
