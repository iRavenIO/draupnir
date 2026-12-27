// The fourteen inputs of a column: how a stored value is shown, and how it is written.
import { Button, Field, FileDrop, Input, MultiSelect, Select } from '@iraven/odin-ui';
import { Switch, Textarea } from '@iraven/odin-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { datesOf } from '../account/common';
import { make } from './muninn';
import { local, numberOf, numberText, wholeDay } from './values';
import type { Value } from './sql';
import { said, type Column } from './views';
import { asError, Why } from './why';
import type { ApiError } from '../../api/client';

export interface Shown {
  language: string;
  /** The installation's own language, for a label that has no other. */
  fallback: string;
  yes: string;
  no: string;
  file: string;
  data: string;
}

/** A list stored as JSON text; anything else is one entry, so that nothing is lost from view. */
function several(value: Value): string[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const list: unknown = JSON.parse(value);
    if (Array.isArray(list)) return list.map(String);
  } catch {
    // Not a list: shown as it is.
  }
  return [value];
}

export function show(column: Column, value: Value, words: Shown): string {
  if (value === null || value === '') return '';
  if (typeof value === 'object') return words.data;
  const label = (one: string) => {
    const choice = column.choices.find((each) => each.value === one);
    return choice ? said(choice.label, words.language, words.fallback) : one;
  };
  const dates = datesOf(words.language);
  switch (column.input) {
    case 'money':
      return typeof value === 'number'
        ? (value / 100).toLocaleString(dates, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : numberText(value, true, words.language);
    case 'number':
      return typeof value === 'number'
        ? value.toLocaleString(dates, { maximumFractionDigits: 20 })
        : value;
    case 'yes_no':
      return value === 1 || value === '1' ? words.yes : words.no;
    case 'choice':
      return label(String(value));
    case 'many_choices':
      return several(value).map(label).join(', ');
    case 'date_time': {
      const at = new Date(String(value));
      return Number.isNaN(at.getTime()) ? String(value) : at.toLocaleString(dates);
    }
    case 'file':
      return words.file;
    default:
      return String(value);
  }
}

const types = {
  text: ['text', 'off'],
  email: ['email', 'email'],
  phone: ['tel', 'tel'],
  link: ['url', 'url'],
} as const;

/** Why a row cannot be saved yet. */
export type Block = 'upload' | 'value';

export interface EditorProps {
  column: Column;
  value: Value;
  onChange: (value: Value) => void;
  words: Shown;
  disabled: boolean;
  error: string | undefined;
  /** Where a chosen file is kept. */
  folder: string;
  /** Only the own space takes files here. */
  files: boolean;
  /** The column keeps a whole number of any length. */
  exact: boolean;
  onBlock: (why: Block | undefined) => void;
}

export function Editor(props: EditorProps) {
  const { column, value, onChange, words, disabled, error } = props;
  const { t } = useTranslation();
  const label = said(column.label, words.language, words.fallback) || column.name;
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const written = (next: string) => onChange(next === '' ? null : next);
  const field = (children: React.ReactNode) => (
    <Field label={label} error={error}>
      {children}
    </Field>
  );
  const labelled = column.choices.map((one) => ({
    value: one.value,
    label: said(one.label, words.language, words.fallback) || one.value,
  }));
  switch (column.input) {
    case 'long_text':
      return field(
        <Textarea
          dir="auto"
          rows={5}
          value={text}
          disabled={disabled}
          onChange={(event) => written(event.target.value)}
        />,
      );
    case 'number':
    case 'money': {
      const cents = column.input === 'money';
      return (
        <Typed
          {...props}
          label={label}
          type="text"
          mode="decimal"
          format={(stored) => numberText(stored, cents, words.language)}
          parse={(typed) => numberOf(typed, cents, props.exact, words.language)}
          wrong={t('safe.section.notNumber')}
        />
      );
    }
    case 'time':
      return field(
        <Input
          type="time"
          value={text}
          disabled={disabled}
          onChange={(event) => written(event.target.value)}
        />,
      );
    case 'date':
      return (
        <Typed
          {...props}
          label={label}
          type="date"
          format={() => text}
          parse={(typed) => (!typed ? null : wholeDay(typed) ? typed : undefined)}
          wrong={t('safe.section.wholeDate')}
        />
      );
    case 'date_time':
      return (
        <Typed
          {...props}
          label={label}
          type="datetime-local"
          step={local(text).length > 16 ? 1 : undefined}
          format={() => local(text)}
          parse={(typed) => {
            if (!typed) return null;
            const at = new Date(typed);
            if (!wholeDay(typed) || Number.isNaN(at.getTime())) return undefined;
            return at.toISOString().replace('.000Z', 'Z');
          }}
          wrong={t('safe.section.wholeDate')}
        />
      );
    case 'yes_no':
      return (
        <div className="flex flex-col gap-1">
          <Switch
            label={label}
            checked={value === 1 || value === '1'}
            disabled={disabled}
            onCheckedChange={(on) => onChange(on ? 1 : 0)}
          />
          {error && <p role="alert">{error}</p>}
        </div>
      );
    case 'choice': {
      const options = [...labelled];
      // What is stored and is no choice any more stays, and can be seen.
      if (text && !options.some((one) => one.value === text)) {
        options.push({ value: text, label: text });
      }
      return field(
        <Select
          aria-label={label}
          disabled={disabled}
          options={options}
          value={text}
          onValueChange={written}
          labels={{ placeholder: t('safe.section.choose') }}
        />,
      );
    }
    case 'many_choices': {
      const chosen = several(value);
      const others = chosen.filter((one) => !labelled.some((each) => each.value === one));
      return field(
        <MultiSelect
          aria-label={label}
          disabled={disabled}
          options={[...labelled, ...others.map((one) => ({ value: one, label: one }))]}
          value={chosen}
          onValueChange={(next) => onChange(next.length ? JSON.stringify(next) : null)}
          labels={{
            placeholder: t('safe.section.choose'),
            options: label,
            remove: t('safe.section.remove'),
            none: t('safe.section.noChoice'),
          }}
        />,
      );
    }
    case 'file':
      return <Kept {...props} label={label} />;
    default: {
      const [type, autoComplete] = types[column.input];
      return field(
        <Input
          type={type}
          dir="auto"
          autoComplete={autoComplete}
          value={text}
          disabled={disabled}
          onChange={(event) => written(event.target.value)}
        />,
      );
    }
  }
}

/**
 * A field whose typed text is kept apart from what is stored, until it says a whole value. A stored
 * value that nobody touched is never rewritten.
 */
function Typed(
  props: EditorProps & {
    label: string;
    type: string;
    mode?: 'decimal';
    step?: number | undefined;
    format: (value: Value) => string;
    parse: (typed: string) => Value | undefined;
    wrong: string;
  },
) {
  const { value, onChange, onBlock, disabled, error, format, parse } = props;
  const [typed, setTyped] = useState<{ of: Value; text: string; bad: boolean }>();
  // Another value from outside, such as the one of another person, takes the place of the text.
  const own = typed && Object.is(typed.of, value) ? typed : undefined;
  return (
    <Field label={props.label} error={own?.bad ? props.wrong : error}>
      <Input
        type={props.type}
        inputMode={props.mode}
        step={props.step}
        value={own ? own.text : format(value)}
        disabled={disabled}
        onChange={(event) => {
          const text = event.target.value;
          // A half-typed date reads as empty; the browser says so.
          const next = event.target.validity.badInput ? undefined : parse(text);
          setTyped({ of: next === undefined ? value : next, text, bad: next === undefined });
          onBlock(next === undefined ? 'value' : undefined);
          if (next !== undefined) onChange(next);
        }}
      />
    </Field>
  );
}

/** A file of the space: it is uploaded at once, and the row keeps its id when it is saved. */
function Kept(props: EditorProps & { label: string }) {
  const { label, value, onChange, words, disabled, error, folder, files, onBlock } = props;
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ApiError>();
  const [name, setName] = useState('');
  const take = async (file: File) => {
    setBusy(true);
    onBlock('upload');
    setFailed(undefined);
    try {
      // Its own folder, so that no file of the person is written over.
      const path = `files/${folder}/${crypto.randomUUID().slice(0, 8)}/${file.name}`;
      const made = await make(path.normalize('NFC'), file, crypto.randomUUID());
      setName(file.name);
      onChange(made.id);
    } catch (error) {
      setFailed(asError(error));
    } finally {
      setBusy(false);
      onBlock(undefined);
    }
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend>{label}</legend>
      {value !== null && value !== '' && (
        <p className="wrap-anywhere">
          <bdi>{name || words.file}</bdi>
        </p>
      )}
      {files && (
        <FileDrop
          disabled={disabled}
          loading={busy}
          onFiles={([file]) => file && void take(file)}
          labels={{
            choose: t('safe.section.chooseFile'),
            drop: t('safe.section.dropFile'),
            loading: t('common.loading'),
          }}
        />
      )}
      {value !== null && value !== '' && !disabled && (
        <Button className="self-start" onClick={() => onChange(null)}>
          {t('safe.section.noFile')}
        </Button>
      )}
      <Why write error={failed} />
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
