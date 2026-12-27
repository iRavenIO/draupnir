// The safe is loaded when it is opened, so that nobody waits for it on another page.
import { Button, Skeleton } from '@iraven/odin-ui';
import { useEffect, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

export function SafePage() {
  const { t } = useTranslation();
  const [Page, setPage] = useState<ComponentType>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    import('./safe/Safe').then(
      ({ Safe }) => setPage(() => Safe),
      () => setFailed(true),
    );
  }, [turn]);
  if (Page) return <Page />;
  if (!failed) return <Skeleton label={t('common.loading')} />;
  return (
    <>
      <h1 className="font-display text-page font-bold">{t('nav.safe')}</h1>
      <p role="alert">{t('safe.failed')}</p>
      <Button
        className="self-start"
        onClick={() => {
          setFailed(false);
          setTurn(turn + 1);
        }}
      >
        {t('common.retry')}
      </Button>
    </>
  );
}
