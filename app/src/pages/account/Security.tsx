// Security, one page: a judgement, the ways to sign in, the devices and the account.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { Loaded } from './common';
import { YourAccount } from './Data';
import { Identities } from './Identities';
import { DEVICES, Judged, WAYS } from './Judged';
import { Group, Inside, Lines, Sheet } from './Line';
import { AddPasskey, Passkeys } from './Passkeys';
import { Password } from './Password';
import { Sessions } from './Sessions';
import { useStanding } from './standing';
import { Totp } from './Totp';

export function Security() {
  const { t } = useTranslation();
  const { me, keys, links, devices, judgement } = useStanding();
  const { hash } = useLocation();
  // While a form is open its button is the main one, and the judgement has none.
  const [settingUp, setSettingUp] = useState(false);
  const [changing, setChanging] = useState(false);
  const read = me.data !== undefined;
  useEffect(() => {
    if (read && hash) document.getElementById(hash.slice(1))?.focus();
  }, [read, hash]);

  return (
    <Sheet title={t('nav.security')} text={t('account.about.security')}>
      <Judged judgement={judgement} answered={settingUp || changing} />
      <Loaded page load={me}>
        {(who) => (
          <>
            <Group id={WAYS} title={t('account.ways')}>
              <Lines>
                <Passkeys me={who} load={keys} />
                <Password me={who} main={!settingUp} onOpen={setChanging} />
                <Totp me={who} reload={me.reload} onSetUp={setSettingUp} />
                <Identities me={who} load={links} />
              </Lines>
              <Inside>
                <AddPasskey me={who} load={keys} />
              </Inside>
            </Group>
            <Group id={DEVICES} title={t('account.devices')}>
              <Sessions load={devices} />
            </Group>
            <Group id="yours" title={t('account.yours')}>
              <YourAccount me={who} />
            </Group>
          </>
        )}
      </Loaded>
    </Sheet>
  );
}
