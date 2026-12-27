// What the person spent, and what is left. The answer holds no provider and
// no price of one, and the page asks for none.
import { BarChart, Progress } from '@iraven/odin-ui';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { datesOf, Loaded, useLoad } from '../account/common';
import { Group, Inside, Lines, Nothing, Sheet } from '../account/Line';
import { axisMoney, money } from './money';

const PATH = '/huginn/v1/usage/me';
const DAYS = 30;

interface Spent {
  credits: number;
  calls: number;
}
interface Row extends Spent {
  day: string;
  name: string;
}
interface Ceiling {
  whose: string;
  window: string;
  percent: number;
  /** Not told for a limit that others use too. */
  left?: number;
  limit?: number;
  renews: string;
}
interface Usage {
  today: Spent;
  month: Spent;
  ceilings: Ceiling[];
  rows: Row[];
}

const WHOSE = ['user', 'group', 'installation', 'key'];
const WINDOWS = ['day', 'week', 'month'];
const known = (list: string[], value: unknown) =>
  list.includes(textOf(value)) ? textOf(value) : 'other';

const numberOf = (value: unknown) => (typeof value === 'number' ? value : undefined);
const spent = (value: unknown): Spent => ({
  credits: (isRecord(value) && numberOf(value['credits'])) || 0,
  calls: (isRecord(value) && numberOf(value['calls'])) || 0,
});

function read(body: unknown): Usage {
  if (!isRecord(body) || !isRecord(body['today']) || !Array.isArray(body['ceilings'])) {
    throw new ApiError(200, 'internal', 'The answer could not be read.');
  }
  const rows = Array.isArray(body['rows']) ? body['rows'].filter(isRecord) : [];
  return {
    today: spent(body['today']),
    month: spent(body['month']),
    ceilings: body['ceilings'].filter(isRecord).map((one) => {
      const limit = numberOf(one['limit_credits']);
      const used = numberOf(one['used_credits']);
      return {
        whose: known(WHOSE, one['subject_kind']),
        window: known(WINDOWS, one['window']),
        percent: Math.min(100, Math.max(0, numberOf(one['used_percent']) ?? 0)),
        renews: textOf(one['resets_at']),
        ...(limit !== undefined &&
          used !== undefined && { limit, left: Math.max(0, limit - used) }),
      };
    }),
    rows: rows.map((one) => ({
      ...spent(one),
      day: textOf(one['day']).slice(0, 10),
      name: textOf(one['name']),
    })),
  };
}

/** A day so many days ago by the person's own clock, as yyyy-MM-dd. */
function dayBefore(days: number) {
  const at = new Date();
  at.setDate(at.getDate() - days);
  return at.toLocaleDateString('sv');
}

export function Usage() {
  const { t } = useTranslation();
  const [days] = useState(() => Array.from({ length: DAYS }, (_, k) => dayBefore(DAYS - 1 - k)));
  const [path] = useState(() => {
    const query = new URLSearchParams({
      group_by: 'day,name',
      from: days[0]!,
      to: days.at(-1)!,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    return `${PATH}?${query.toString()}`;
  });
  const load = useLoad(path, read);
  return (
    <Sheet title={t('nav.usage')} text={t('usage.about')}>
      <Loaded page load={load}>
        {(usage) => (
          <>
            <Group title={t('usage.left')}>
              {usage.ceilings.length === 0 ? (
                <Nothing title={t('usage.noLimit')} text={t('usage.noLimitText')} />
              ) : (
                <Lines>
                  {usage.ceilings.map((one, at) => (
                    <Limit key={at} of={one} />
                  ))}
                </Lines>
              )}
            </Group>
            <Group title={t('usage.used')}>
              <Inside>
                <dl className="flex flex-wrap gap-x-7 gap-y-3">
                  <Sum title={t('usage.today')} of={usage.today} />
                  <Sum title={t('usage.month')} of={usage.month} />
                </dl>
              </Inside>
              <Inside>
                <ByDay days={days} rows={usage.rows} />
              </Inside>
            </Group>
            {usage.rows.length > 0 && (
              <Group title={t('usage.byName')}>
                <ByName rows={usage.rows} />
              </Group>
            )}
          </>
        )}
      </Loaded>
    </Sheet>
  );
}

function Sum({ title, of }: { title: string; of: Spent }) {
  const { t, i18n } = useTranslation();
  return (
    <div>
      <dt className="text-text-muted">{title}</dt>
      <dd className="font-display text-dialog font-bold">{money(i18n.language, of.credits)}</dd>
      <dd className="text-text-muted">{t('usage.calls', { count: of.calls })}</dd>
    </div>
  );
}

function Limit({ of }: { of: Ceiling }) {
  const { t, i18n } = useTranslation();
  const at = new Date(of.renews);
  const day = Number.isNaN(at.getTime())
    ? ''
    : new Intl.DateTimeFormat(datesOf(i18n.language), { day: 'numeric', month: 'long' })
        .format(at)
        .replaceAll(' ', '\u00a0');
  const words = [
    of.left !== undefined && of.limit !== undefined
      ? t('usage.leftOf', {
          left: money(i18n.language, of.left),
          limit: money(i18n.language, of.limit),
        })
      : t('usage.leftPercent', { percent: 100 - of.percent }),
    day && t('usage.renews', { day }),
  ];
  const whose = t(`usage.whose.${of.whose}`);
  // The bar is data; only near its end or at it does it take the colour of a state, with a sign and words.
  const level = of.percent >= 100 ? 'full' : of.percent >= 80 ? 'near' : 'percent';
  return (
    <li data-limit={level} className="flex min-w-0 flex-col gap-1 px-4 py-3">
      <Progress
        label={of.window === 'other' ? whose : `${whose}, ${t(`usage.window.${of.window}`)}`}
        value={of.percent}
        labels={{ value: (percent) => t(`usage.${level}`, { percent }) }}
      />
      <p className="text-text-muted">{words.filter(Boolean).join(' ')}</p>
    </li>
  );
}

function ByDay({ days, rows }: { days: string[]; rows: Row[] }) {
  const { t, i18n } = useTranslation();
  const { language } = i18n;
  const data = useMemo(() => {
    const said = new Intl.DateTimeFormat(datesOf(language), { day: 'numeric', month: 'short' });
    return days.map((day) => ({
      id: day,
      label: said.format(new Date(`${day}T12:00:00`)),
      values: {
        cost: rows.filter((one) => one.day === day).reduce((sum, one) => sum + one.credits, 0),
      },
    }));
  }, [days, rows, language]);
  if (rows.length === 0) return <p className="text-text-muted">{t('usage.none')}</p>;
  return (
    <div className="w-full min-w-0">
      <p className="pb-2 font-semibold">{t('usage.byDay')}</p>
      <BarChart
        bare
        title={t('usage.byDay')}
        series={[{ key: 'cost', name: t('usage.cost') }]}
        data={data}
        format={(credits) => money(language, credits)}
        formatAxis={(credits, step) => axisMoney(language, credits, step)}
        labels={{ label: t('usage.day') }}
      />
    </div>
  );
}

function ByName({ rows }: { rows: Row[] }) {
  const { t, i18n } = useTranslation();
  const sums = new Map<string, Spent>();
  for (const { name, credits, calls } of rows) {
    const before = sums.get(name) ?? { credits: 0, calls: 0 };
    sums.set(name, { credits: before.credits + credits, calls: before.calls + calls });
  }
  const list = [...sums].sort(([, a], [, b]) => b.credits - a.credits);
  const number = 'py-3 pe-4 text-end whitespace-nowrap tabular-nums';
  return (
    <table className="w-full">
      <thead>
        <tr className="border-b border-border text-small text-text-muted">
          <th scope="col" className="w-full px-4 py-2 text-start font-regular">
            {t('usage.name')}
          </th>
          <th scope="col" className="py-2 pe-4 text-end font-regular">
            {t('usage.callsHead')}
          </th>
          <th scope="col" className="py-2 pe-4 text-end font-regular">
            {t('usage.cost')}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {list.map(([name, sum]) => (
          <tr key={name}>
            <td className="px-4 py-3 font-semibold wrap-anywhere">
              <bdi>{name || t('usage.noName')}</bdi>
            </td>
            <td className={`${number} text-text-muted`}>
              {new Intl.NumberFormat(i18n.language).format(sum.calls)}
            </td>
            <td className={number}>{money(i18n.language, sum.credits)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
