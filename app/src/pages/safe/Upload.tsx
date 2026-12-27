// An upload of one file, into the open folder. It is sent by a press, under the name that is shown,
// and never over a file that is there without a press that says so.
import { Button, Field, Input } from '@iraven/odin-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ApiError } from '../../api/client';
import { useUnsaved } from '../../shell/leave';
import { submit } from '../signin/shared';
import { make, overwrite, readNumbers, readOut, type Reference } from './muninn';
import { focused, Hidden } from './NameForm';
import { bytes } from './names';
import { asError, clashOf, useRead, useWrite, Why } from './why';

export interface UploadProps {
  folder: string;
  /** Of a section of the owner: its folder, its types and its largest size. */
  within?: string | undefined;
  flat?: boolean;
  space?: string | undefined;
  types?: string[] | undefined;
  maxMb?: number | undefined;
  onDone: () => void;
  onCancel: () => void;
}

export function Upload(props: UploadProps) {
  const { folder, within, flat, space, types = [], maxMb, onDone, onCancel } = props;
  const { t, i18n } = useTranslation();
  const [chosen, setChosen] = useState<{ file: File; turn: number }>();
  const [name, setName] = useState('');
  const [missing, setMissing] = useState(false);
  /** The file that has the name already. */
  const [taken, setTaken] = useState<{ file: string; version: number }>();
  const [stated, setStated] = useState(false);
  /** What had to be read before the file could be sent, and was not: nothing was written then. */
  const [unread, setUnread] = useState<ApiError>();
  const { busy, error, write, clear } = useWrite();
  const numbers = useRead('room', (signal) => readNumbers(signal, space));
  useUnsaved(busy ? t('safe.upload.leave') : undefined);

  const room = numbers.value && Math.max(0, numbers.value.limit_bytes - numbers.value.bytes);
  // Said here before it is sent: a browser may show a refused large body as no answer at all.
  const tooMuch = room !== undefined && chosen !== undefined && chosen.file.size > room;
  const path = name.trim().normalize('NFC');
  const type = chosen?.file.type ?? '';
  const allowed = types.some((one) =>
    one.endsWith('/*') ? type.startsWith(one.slice(0, -1)) : one === type,
  );
  /** Why the section does not take this file, as a key. */
  let refused: string | undefined;
  if (chosen && types.length && !allowed) refused = 'safe.upload.type';
  else if (chosen && maxMb && chosen.file.size > maxMb * 1024 * 1024) refused = 'safe.upload.large';
  else if (within !== undefined && path) {
    if (!path.startsWith(within)) refused = 'safe.upload.outside';
    else if (flat && path.slice(within.length).includes('/')) refused = 'safe.upload.flat';
  }
  const fresh = () => {
    setTaken(undefined);
    setStated(false);
    setMissing(false);
    setUnread(undefined);
    clear();
  };

  const send = (over?: { file: string; version: number }) => {
    setMissing(!chosen || !path);
    setUnread(undefined);
    if (!chosen || !path) return;
    void write(`${chosen.turn} ${over?.version ?? 0} ${path}`, async (key) => {
      if (!over) {
        try {
          await make(path, chosen.file, key, undefined, space);
        } catch (failed) {
          const met = clashOf(failed);
          if (!met?.file || !met.version) throw failed;
          return setTaken(met);
        }
        return onDone();
      }
      // A new version without them would remove the references that an application attached.
      let refs: Reference[];
      try {
        ({ refs } = await readOut({ id: over.file, space }));
      } catch (failed) {
        return setUnread(asError(failed));
      }
      if (refs.some((one) => one.how === 'stated')) return setStated(true);
      try {
        await overwrite({ id: over.file, base: over.version, space }, chosen.file, key);
      } catch (failed) {
        // It changed once more: the next press asks again what is there.
        if (clashOf(failed)) setTaken(undefined);
        throw failed;
      }
      onDone();
    });
  };

  return (
    <form
      noValidate
      className="flex w-full max-w-(--width-read) min-w-0 flex-col gap-3"
      onSubmit={submit(() => {
        if (!tooMuch && !taken && !refused) send();
      })}
    >
      <Field
        label={t('safe.upload.file')}
        error={missing && !chosen ? t('safe.upload.none') : undefined}
      >
        <Input
          ref={focused}
          type="file"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            fresh();
            if (!file) return setChosen(undefined);
            setChosen({ file, turn: (chosen?.turn ?? 0) + 1 });
            setName(folder + file.name.normalize('NFC'));
          }}
        />
      </Field>
      {chosen && (
        <Field
          label={t('safe.name.label')}
          help={t('safe.name.help')}
          error={missing && !path ? t('safe.name.empty') : undefined}
        >
          <Input
            dir="auto"
            value={name}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              fresh();
              setName(event.target.value);
            }}
          />
        </Field>
      )}
      <Hidden name={path} />
      {refused && (
        <p role="alert" className="text-danger">
          {t(refused, { n: maxMb, folder: within })}
        </p>
      )}
      {(tooMuch || taken) && (
        <p role="alert" className="text-danger">
          {tooMuch
            ? t('safe.upload.noRoom', { room: bytes(room, i18n.language) })
            : t(stated ? 'safe.upload.stated' : 'safe.upload.taken')}
        </p>
      )}
      <p role="status" className="text-body empty:hidden">
        {busy && t('safe.upload.busy')}
      </p>
      <Why write error={error} />
      <Why error={unread} />
      <div className="flex min-w-0 flex-wrap gap-2">
        {!tooMuch && !taken && (
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            labels={{ loading: t('common.loading') }}
          >
            {t('safe.upload.do')}
          </Button>
        )}
        {!tooMuch && taken && !stated && (
          <Button
            loading={busy}
            labels={{ loading: t('common.loading') }}
            onClick={() => send(taken)}
          >
            {t('safe.upload.replace')}
          </Button>
        )}
        {!busy && (
          <Button data-cancel onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}
