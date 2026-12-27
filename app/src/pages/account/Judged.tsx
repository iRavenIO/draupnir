// The judgement in words, with the way to what answers it.
import { buttonClass } from '@iraven/odin-ui';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { Judgement } from './judge';

export const WAYS = 'ways';
export const DEVICES = 'devices';

/** `answered`: a form is open further down the page. Its button is the main one, so there is none here. */
export function Judged({
  judgement,
  answered = false,
}: {
  judgement: Judgement | undefined;
  answered?: boolean;
}) {
  const { t } = useTranslation();
  if (!judgement) return null;
  if (judgement.kind === 'good') {
    return (
      <p
        role="status"
        className="flex items-center gap-3 rounded-card bg-success-subtle p-4 font-semibold"
      >
        <CircleCheck aria-hidden className="size-(--size-icon) shrink-0 text-success" />
        {t('account.judge.good')}
      </p>
    );
  }
  const { kind } = judgement;
  const count = judgement.kind === 'oldDevice' ? judgement.days : 0;
  const target = kind === 'oldDevice' ? DEVICES : WAYS;
  return (
    <section
      aria-labelledby="judged"
      className="flex min-w-0 gap-3 rounded-card bg-warning-subtle p-4"
    >
      <TriangleAlert aria-hidden className="mt-1 size-(--size-icon) shrink-0 text-warning" />
      <div className="flex min-w-0 flex-col items-start gap-3">
        <div className="wrap-anywhere">
          <h2 id="judged" className="font-display text-dialog font-bold">
            {t(`account.judge.${kind}.title`, { count })}
          </h2>
          <p>{t(`account.judge.${kind}.why`)}</p>
        </div>
        {!answered && (
          <Link
            to={`/account/security#${target}`}
            className={buttonClass('primary')}
            onClick={() => document.getElementById(target)?.focus()}
          >
            {t(`account.judge.${kind}.do`)}
          </Link>
        )}
      </div>
    </section>
  );
}
