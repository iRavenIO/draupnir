// A secret that is shown one time: a new key, or the recovery codes. Only its own button closes it, so that
// Escape or a press outside cannot lose it.
import { Button, CopyButton, Dialog } from '@iraven/odin-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Warned } from '../signin/shared';
import { save } from './common';

export function Once({
  title,
  name,
  secret,
  file,
  onClose,
}: {
  title: string;
  /** What the secret is called. */
  name: string;
  /** One secret, or a list of them. The caller drops it in `onClose`. */
  secret: string | string[];
  /** The name of the file that it can be saved as. */
  file?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const text = typeof secret === 'string' ? secret : secret.join('\n');
  return (
    <Dialog
      open
      dismissible={false}
      title={title}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('account.done')}
        </Button>
      }
    >
      <Warned>{t('account.shownOnce')}</Warned>
      <div
        ref={box}
        role="group"
        aria-label={name}
        dir="ltr"
        className="rounded-row border border-border bg-field p-3 font-mono text-body break-all text-text select-all"
      >
        {typeof secret === 'string' ? (
          <code>{secret}</code>
        ) : (
          <ul className="grid grid-cols-2 gap-2">
            {secret.map((one, index) => (
              <li key={index}>{one}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton
          text={text}
          label={t('account.copy')}
          copied={t('errors.copied')}
          failed={t('account.copyFailed')}
          onFail={() => box.current && window.getSelection()?.selectAllChildren(box.current)}
        />
        {file && (
          <Button onClick={() => save(file, new Blob([`${text}\n`], { type: 'text/plain' }))}>
            {t('account.totp.download')}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
