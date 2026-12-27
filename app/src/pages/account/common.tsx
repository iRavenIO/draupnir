// What the pages of "My account" share: reading, the words of a refusal, the new sign-in that a
// sensitive change asks for, what is kept over it, and the question before something is removed.
import { Button, Dialog, Field, Input } from '@iraven/odin-ui';
import { TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { api, ApiError } from '../../api/client';
import { isRecord, textOf } from '../../api/read';
import { useSession } from '../../shell/session';
import { Refusal, Stated, submit } from '../signin/shared';
import { formClass, GroupsToCome, Inside, LinesToCome, Sheeted } from './Line';

export const ME = '/heimdall/v1/me';

export interface Me {
  email: string;
  name: string;
  hasPassword: boolean;
  hasTotp: boolean;
}

export function readMe(body: unknown): Me {
  if (!isRecord(body) || typeof body['email'] !== 'string') {
    throw new ApiError(200, 'internal', 'The answer could not be read.');
  }
  return {
    email: body['email'],
    name: textOf(body['display_name']),
    hasPassword: body['has_password'] === true,
    hasTotp: body['has_totp'] === true,
  };
}

/** The entries of a list in an answer, each looked at. An entry without an id is left out. */
export function entries(body: unknown, name: string): Record<string, unknown>[] {
  const list = isRecord(body) ? body[name] : undefined;
  if (!Array.isArray(list)) throw new ApiError(200, 'internal', 'The answer could not be read.');
  return list.filter(isRecord).filter((one) => /^[A-Za-z0-9_-]+$/.test(textOf(one['id'])));
}

/** Reads a route once, and again on `reload`. An older answer never replaces a newer one. */
export function useLoad<T>(path: string, read: (body: unknown) => T) {
  const [state, setState] = useState<{ data?: T; failure?: ApiError }>({});
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const data = read(await api<unknown>('GET', path));
      if (mine === latest.current) setState({ data });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError(0, 'internal', '');
      if (mine === latest.current) setState({ failure });
    }
  }, [path, read]);
  useEffect(() => {
    void reload();
    return () => void (latest.current += 1);
  }, [reload]);
  return { ...state, reload };
}

/** What a load brought, or its shape, or why not. `page` stands on the page, else it is in a card. */
export function Loaded<T>({
  load,
  page = false,
  children,
}: {
  page?: boolean;
  load: { data?: T; failure?: ApiError; reload: () => Promise<void> };
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation();
  if (load.data !== undefined) return children(load.data);
  if (!load.failure) {
    const label = t('common.loading');
    return page ? <GroupsToCome label={label} /> : <LinesToCome label={label} />;
  }
  const failed = (
    <Inside>
      <Problem error={load.failure} />
      <Button onClick={() => void load.reload()}>{t('common.retry')}</Button>
    </Inside>
  );
  return page ? <Sheeted>{failed}</Sheeted> : failed;
}

export const reasonOf = (error: ApiError | undefined) =>
  isRecord(error?.details) ? textOf(error.details['reason']) : '';

export const needsSignIn = (error: ApiError | undefined) =>
  error?.code === 'forbidden' && reasonOf(error) === 'sign_in_again';

/** The words of a refusal that the account pages say themselves, as a key; else undefined. */
function ownWords(error: ApiError): string | undefined {
  const details = isRecord(error.details) ? error.details : {};
  if (error.code === 'last_signin_method') return 'account.errors.lastMethod';
  if (error.code === 'version_conflict') return 'account.errors.changed';
  if (error.code === 'not_found') return 'account.errors.gone';
  if (error.code === 'forbidden') {
    if (reasonOf(error) === 'owner') return 'account.errors.owner';
    return 'account.errors.off';
  }
  if (error.code !== 'invalid_request') return undefined;
  if (reasonOf(error) === 'mail_not_set_up') return 'account.errors.noMail';
  if (details['field'] === 'keys') return 'account.errors.keyLimit';
  if (details['field'] === 'scopes') return 'account.errors.scopes';
  if (details['field'] === 'name' || details['field'] === 'display_name') {
    return 'account.errors.name';
  }
  if (details['field'] === 'credential') return 'account.errors.passkeyRefused';
  return undefined;
}

export function Problem({ error }: { error: ApiError | undefined }) {
  const { t } = useTranslation();
  if (!error) return null;
  const key = ownWords(error);
  if (!key) return <Refusal error={error} />;
  return <Stated alert words={t(key)} />;
}

const DRAFT = 'odin.portal.draft';

type Draft = Record<string, string>;

function kept(name: string, user: string): Draft {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(DRAFT) ?? 'null');
    if (!isRecord(value) || value['name'] !== name || value['user'] !== user) return {};
    const fields = isRecord(value['fields']) ? value['fields'] : {};
    return Object.fromEntries(
      Object.entries(fields).filter((e): e is [string, string] => typeof e[1] === 'string'),
    );
  } catch {
    return {};
  }
}

/**
 * What the person has typed in a form. `keep` writes it away before a new sign-in, and the form
 * takes it back afterwards, once. Never give it a password, a code or any other secret.
 */
export function useDraft(name: string) {
  const { state } = useSession();
  const user = state.status === 'signed_in' ? state.user.id : '';
  const [fields, setFields] = useState<Draft>(() => kept(name, user));
  useEffect(() => {
    if (Object.keys(kept(name, user)).length) window.sessionStorage.removeItem(DRAFT);
  }, [name, user]);
  return {
    fields,
    set: (field: string, value: string) => setFields((now) => ({ ...now, [field]: value })),
    clear: () => setFields({}),
    keep: () =>
      window.sessionStorage.setItem(DRAFT, JSON.stringify({ name, user, fields: { ...fields } })),
  };
}

/**
 * Shown when a change asks for a sign-in that is not older than ten minutes. `keep` saves what was
 * typed; `onCode`, where the route takes one, sends a code in place of the new sign-in.
 */
export function Refused({
  error,
  keep,
  onCode,
}: {
  error: ApiError | undefined;
  keep?: () => void;
  onCode?: ((code: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { auth } = useSession();
  const { pathname } = useLocation();
  const code = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), [error]);
  if (!needsSignIn(error)) return <Problem error={error} />;
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="flex w-full min-w-0 flex-col items-start gap-3 rounded-row bg-warning-subtle p-3 outline-none"
    >
      <p role="alert" className="flex items-start gap-2">
        <TriangleAlert aria-hidden className="mt-(--space-half) size-4 shrink-0 text-warning" />
        {t('account.again.text')}
      </p>
      <Button
        onClick={() => {
          keep?.();
          void auth.signIn(pathname, { login: true });
        }}
      >
        {t('account.again.signIn')}
      </Button>
      {onCode && (
        <form
          className={formClass}
          onSubmit={submit(() => {
            const value = code.current?.value.trim() ?? '';
            if (code.current) code.current.value = '';
            if (value) onCode(value);
          })}
        >
          <Field label={t('account.again.code')}>
            <Input ref={code} autoComplete="one-time-code" />
          </Field>
          <Button type="submit">{t('account.again.useCode')}</Button>
        </form>
      )}
    </div>
  );
}

// In its dialog a deletion is the one filled thing. The package's danger button has no filled look yet.
export const endClass =
  'border-danger! bg-danger! text-card! hover:opacity-90 disabled:border-transparent! disabled:bg-well! disabled:text-text-3!';

/**
 * A button that asks once more before it removes something. With `leaves` nothing is lost that a new
 * sign-in does not bring back, and the button does not warn.
 */
export function Remove({
  label,
  short,
  question,
  leaves = false,
  onConfirm,
}: {
  /** What is done, with its thing: the title of the question and the word on its button. */
  label: string;
  /** Said on the button of a line, where the line names the thing; a part of `label`. */
  short?: string;
  question: string;
  leaves?: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={label}
      labels={{ close: t('common.close') }}
      trigger={
        <Button variant={leaves ? 'secondary' : 'danger'} aria-label={short ? label : undefined}>
          {short ?? label}
        </Button>
      }
      footer={
        <>
          <Button data-cancel onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            className={endClass}
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            {label}
          </Button>
        </>
      }
    >
      <p className="text-body wrap-anywhere">{question}</p>
    </Dialog>
  );
}

export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex w-full max-w-(--width-read) min-w-0 flex-col items-start gap-3"
    >
      <h2 className="font-display text-dialog font-bold">{title}</h2>
      {children}
    </section>
  );
}

/** How the language of the page writes a date. English is "24 December": the day comes first. */
export const datesOf = (language: string) => (language === 'en' ? 'en-GB' : language);

/** The last second of a day, as the person's own clock has it: a key "until" a day works that whole day. */
export const endOfDay = (day: string) =>
  new Date(`${day}T23:59:59`).toISOString().replace('.000', '');

/** A date of an answer in the language of the page; a dash when there is none. */
export function useWhen() {
  const { i18n } = useTranslation();
  return (value: unknown) => {
    const at = new Date(textOf(value));
    if (!textOf(value) || Number.isNaN(at.getTime())) return '-';
    return new Intl.DateTimeFormat(datesOf(i18n.language), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(at);
  };
}

/** A day as it is said: today, yesterday, or "2 October", with the year when it is another. */
export function useDay() {
  const { i18n } = useTranslation();
  return (value: unknown) => {
    const at = new Date(textOf(value));
    if (!textOf(value) || Number.isNaN(at.getTime())) return undefined;
    const now = new Date();
    const midnight = (of: Date) => new Date(of).setHours(0, 0, 0, 0);
    const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
    if (days === 0 || days === -1) {
      return new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' }).format(days, 'day');
    }
    const date = new Intl.DateTimeFormat(datesOf(i18n.language), {
      day: 'numeric',
      month: 'long',
      ...(at.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
    }).format(at);
    // A line does not end between the day and the month.
    return date.replaceAll(' ', '\u00a0');
  };
}

/** A moment as it is said: "24 December, 10:42", with the year when it is another. */
export function useTime() {
  const { i18n } = useTranslation();
  return (value: unknown) => {
    const at = new Date(textOf(value));
    if (!textOf(value) || Number.isNaN(at.getTime())) return '-';
    const language = datesOf(i18n.language);
    const date = new Intl.DateTimeFormat(language, {
      day: 'numeric',
      month: 'long',
      ...(at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    }).format(at);
    const clock = new Intl.DateTimeFormat(language, { timeStyle: 'short' }).format(at);
    // A line does not end between the day and the month.
    return `${date.replaceAll(' ', '\u00a0')}, ${clock}`;
  };
}

/** A file the browser saves. The address of the data lives only for the press. */
export function save(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
