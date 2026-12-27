// The form that asks for a name: of a new note, and of a file that is renamed or moved.
import { Button, Field, Input } from '@iraven/odin-ui';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { ApiError } from '../../api/client';
import { useCancel } from '../../shell/leave';
import { submit } from '../signin/shared';
import { plain, said } from './names';
import { Why } from './why';

/** A field that has the focus as soon as it is there. */
export const focused = (field: HTMLElement | null) => field?.focus();

/** Gives the focus back to the button that opened something, once it is on the page again. */
export function useReturn() {
  const due = useRef(false);
  const ref = useCallback((button: HTMLElement | null) => {
    if (!button || !due.current) return;
    due.current = false;
    button.focus();
  }, []);
  return { ref, back: () => void (due.current = true) };
}

/** Says what a name holds that cannot be seen, before it is a name. */
export function Hidden({ name }: { name: string }) {
  const { t } = useTranslation();
  return (
    <p role="status" className="text-body wrap-anywhere empty:hidden">
      {plain(name) !== name && t('safe.name.hidden', { name: said(name) })}
    </p>
  );
}

export interface NameFormProps {
  initial?: string;
  help: string;
  action: string;
  busy: boolean;
  /** Says what is being done when it cannot be called off any more. */
  held?: string | undefined;
  error: ApiError | undefined;
  /** What was typed, without spaces at its ends and in one spelling. */
  onName: (name: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}

export function NameForm(props: NameFormProps) {
  const { initial = '', help, action, busy, held, error, onName, onCancel, children } = props;
  const { t } = useTranslation();
  const [name, setName] = useState(initial);
  const [empty, setEmpty] = useState(false);
  const typed = name.trim().normalize('NFC');
  const cancel = useCancel(
    !busy && name !== initial && name !== '' ? t('safe.section.leave') : undefined,
  );
  return (
    <form
      noValidate
      className="flex w-full max-w-(--width-read) min-w-0 flex-col gap-3"
      onSubmit={submit(() => {
        setEmpty(!typed);
        if (typed) onName(typed);
      })}
    >
      <Field
        label={t('safe.name.label')}
        help={help}
        error={empty && !typed ? t('safe.name.empty') : undefined}
      >
        <Input
          ref={focused}
          dir="auto"
          value={name}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Hidden name={typed} />
      {children}
      {!(empty && !typed) && <Why write error={error} />}
      <p role="status" className="text-body empty:hidden">
        {held}
      </p>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          labels={{ loading: t('common.loading') }}
        >
          {action}
        </Button>
        <Button disabled={held !== undefined} onClick={() => cancel(onCancel)}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
