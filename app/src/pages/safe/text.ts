// The bytes of a file as text, and back into the same kind of bytes.
import { mostText } from './muninn';

/** What a field for text cannot hold: it knows one way to end a line, and no mark at the start. */
export interface Form {
  mark: string;
  end: '\n' | '\r\n';
}

export interface Text {
  text: string;
  /** The file is longer than what was read. */
  cut: boolean;
  /** Nothing when the lines end in different ways: then a save would change more than was typed. */
  form: Form | undefined;
}

/** Nothing when the bytes are no text in UTF-8. */
export async function textOf(bytes: Blob, size: number): Promise<Text | undefined> {
  const cut = size > bytes.size || bytes.size > mostText;
  let text: string;
  try {
    const reader = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    // With `stream` a sign that is cut in the middle is no fault, and is left out.
    text = reader.decode(new Uint8Array(await bytes.arrayBuffer()), { stream: cut });
  } catch {
    return undefined;
  }
  if (text.includes('\0')) return undefined;
  const mark = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const rest = text.slice(mark.length);
  const plainEnds = rest.replaceAll('\r\n', '\n');
  const windows = plainEnds.length < rest.length;
  const mixed = plainEnds.includes('\r') || (windows && /(?<!\r)\n/.test(rest));
  return {
    text: plainEnds,
    cut,
    form: mixed ? undefined : { mark, end: windows ? '\r\n' : '\n' },
  };
}

export const bytesOf = (text: string, form: Form) =>
  new Blob([form.mark + text.replaceAll('\n', form.end)], { type: 'text/markdown' });
