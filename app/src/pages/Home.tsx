// Home: a greeting, the judgement about the account and where the person is signed in.
import { Link } from '@iraven/odin-ui';
import { Laptop, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link as To } from 'react-router';

import { useSession } from '../shell/session';
import { useBrandName } from '../shell/Brand';
import { Loaded } from './account/common';
import { DEVICES, Judged } from './account/Judged';
import { Group, Inside, Line, Lines, Sheet } from './account/Line';
import { useDevice, useStanding } from './account/standing';

const partOfDay = (hour: number) => (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening');

export function Home() {
  const { t } = useTranslation();
  const { state } = useSession();
  const brand = useBrandName();
  const { me, devices, judgement, now } = useStanding();
  const name = me.data?.name || (state.status === 'signed_in' ? (state.user.name ?? '') : '');
  const device = useDevice();
  const greeting = t(`account.home.${partOfDay(new Date(now).getHours())}`);

  return (
    <Sheet
      title={name ? t('account.home.named', { greeting, name }) : greeting}
      text={t('common.accountAt', { name: brand })}
    >
      <Judged judgement={judgement} />
      <Group title={t('account.devices')}>
        <Loaded load={devices}>
          {(list) => (
            <Lines>
              {list.slice(0, 3).map((one) => {
                const { agent, facts, phone } = device(one);
                const Icon = phone ? Smartphone : Laptop;
                return (
                  <Line
                    key={String(one['id'])}
                    icon={<Icon />}
                    title={<bdi>{agent}</bdi>}
                    detail={facts}
                  />
                );
              })}
            </Lines>
          )}
        </Loaded>
        <Inside>
          <Link asChild className="-my-3 inline-flex min-h-control items-center">
            <To to={`/account/security#${DEVICES}`}>{t('account.home.all')}</To>
          </Link>
        </Inside>
      </Group>
    </Sheet>
  );
}
