// A new note: a name, and what is to stand in it at once.
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ApiError } from '../../api/client';
import { make, type SpaceFile } from './muninn';
import { NameForm } from './NameForm';
import { bytesOf, type Form } from './text';
import { clashOf, useWrite } from './why';

export interface NewNoteProps {
  /** What the note begins with; nothing makes an empty one. */
  body?: () => { text: string; form: Form };
  /** The body is on its way: what is typed now would not be in it. */
  onBusy?: (busy: boolean) => void;
  /** The folder the note is made in, with its slash. */
  folder?: string;
  /** The shared space the note is made in; nothing is the person's own. */
  space?: string | undefined;
  /** No folder can be made. */
  flat?: boolean;
  onMade: (file: SpaceFile) => void;
  onCancel: () => void;
}

export function NewNote(props: NewNoteProps) {
  const { body, onBusy, space, folder = '', flat = false, onMade, onCancel } = props;
  const { t } = useTranslation();
  const { busy, error, write } = useWrite();
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  return (
    <NameForm
      help={t('safe.new.help')}
      action={t('safe.new.make')}
      busy={busy}
      held={busy ? t('safe.new.making') : undefined}
      error={error}
      onCancel={onCancel}
      onName={(name) => {
        // The ending is what makes a note of a file.
        const path = folder + (/\.md$/i.test(name) ? name : `${name}.md`);
        const { text, form } = body?.() ?? { text: '', form: { mark: '', end: '\n' } };
        void write(`${path}\n${text}`, async (key) => {
          if (flat && name.includes('/')) {
            throw new ApiError(400, 'path_invalid', '', '', { reason: 'no_folder' });
          }
          onBusy?.(true);
          const made = await make(path, bytesOf(text, form), key, undefined, space)
            .catch((failed: unknown) => {
              // Where nothing may be yet, "it changed" means that something is there.
              const words = { reason: 'taken' };
              throw clashOf(failed) ? new ApiError(400, 'path_invalid', '', '', words) : failed;
            })
            .finally(() => onBusy?.(false));
          // Who went elsewhere meanwhile is not taken away from there.
          if (here.current) onMade(made);
        });
      }}
    />
  );
}
