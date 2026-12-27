// The application a sign-in is for, and where it sends the user back to. The name is the application's
// own word and may look like anything, so the host stands beside it in our words. Both are isolated in
// their direction.
import { useTranslation } from 'react-i18next';

import { useBrandName } from '../../shell/Brand';
import type { Transaction } from './transaction';

export const PORTAL = 'cli_draupnir';
const CONSOLE = 'cli_yggdrasil';

/** A sentence with a value of the other side in it, set apart from our words. */
export function Said({
  words,
  value,
  ltr,
  plain,
}: {
  words: 'consent.asks' | 'signin.continueTo' | 'consent.returnTo' | 'second.otherApp';
  value: string;
  ltr?: boolean;
  /** Not in bold, where the sentence is one line under a title. */
  plain?: boolean;
}) {
  const { t } = useTranslation();
  const [before, after] = t(words, { value: '\u0000' }).split('\u0000');
  return (
    <p className="wrap-anywhere">
      {before}
      <bdi className={plain ? undefined : 'font-semibold'} {...(ltr && { dir: 'ltr' })}>
        {value}
      </bdi>
      {after}
    </p>
  );
}

/** Where a sign-in for an application leads: its name, unless it is the installation's own, and the host. */
export function Where({ client }: { client: Transaction['client'] }) {
  const { t } = useTranslation();
  const own = useBrandName();
  // Its name is a product name, which the people of an installation do not know.
  const name = client.id === CONSOLE ? t('signin.ownConsole', { name: own }) : client.name;
  if (client.id === PORTAL) return null;
  return (
    <>
      {name && name !== own && <Said words="signin.continueTo" value={name} />}
      {client.redirect_host && (
        <Said words="consent.returnTo" value={client.redirect_host} ltr plain />
      )}
    </>
  );
}
