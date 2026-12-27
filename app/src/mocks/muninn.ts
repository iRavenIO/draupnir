// A fake Muninn that keeps the files of one user, made from the committed description
// (api/muninn.yaml). It was never compared with a running
// one. The tests of the pages and those in a browser both ask it.
import type { components } from '../api/generated/muninn';

type Schemas = components['schemas'];
export type SpaceFile = Schemas['File'];
export type Reference = Schemas['Reference'];

export interface Ask {
  method: string;
  /** Path and query as they were sent, nothing undone. */
  url: string;
  headers: Record<string, string>;
  body: Uint8Array<ArrayBuffer>;
}
export interface Answer {
  status: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
}
interface Kept {
  file: SpaceFile;
  versions: { version: number; size: number; at: string; bytes: Uint8Array<ArrayBuffer> }[];
  out: Reference[];
  into: SpaceFile[];
}

const BASE = '/muninn/v1/spaces/me';
const text = new TextEncoder();
const json = (status: number, body: unknown): Answer => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
export const refusal = (status: number, code: string, details?: object, headers = {}): Answer => ({
  ...json(status, {
    error: { code, message: 'secret server words', request_id: 'req_1', details },
  }),
  headers: { 'content-type': 'application/json', ...headers },
});

const kindOf = (path: string): SpaceFile['kind'] =>
  path.endsWith('.md') ? 'note' : /\.(txt|json|csv)$/.test(path) ? 'text' : 'blob';

export function muninn() {
  const files = new Map<string, Kept>();
  const asked: Ask[] = [];
  const repeats = new Map<string, Answer>();
  let faults: {
    of: RegExp;
    answer: (ask: Ask) => Answer | undefined | Promise<Answer | undefined>;
  }[] = [];
  let head = 0;
  let next = 0;
  let limit = 1_000_000_000;

  const time = () => new Date(Date.UTC(2026, 0, 1, 12, 0, head)).toISOString();
  const conflict = (file: string, version: number) =>
    refusal(409, 'version_conflict', { file, version });

  /** Why a path is refused, or nothing. */
  const barred = (path: string, own?: string): Answer | undefined => {
    const why = (reason: string) => refusal(400, 'path_invalid', { reason });
    const parts = path.split('/');
    if (parts.includes('')) return why('empty');
    if (parts.some((part) => part === '.' || part === '..')) return why('dot_part');
    if (/\p{Cc}/u.test(path)) return why('control_character');
    const holder = [...files.values()].find(
      ({ file }) =>
        !file.deleted_at && file.id !== own && file.path.toLowerCase() === path.toLowerCase(),
    );
    if (!holder) return undefined;
    if (holder.file.path !== path) return why('case_clash');
    return own ? why('taken') : conflict(holder.file.id, holder.file.version);
  };

  const write = (kept: Kept, bytes: Uint8Array<ArrayBuffer>) => {
    head += 1;
    const version = (kept.versions.at(-1)?.version ?? 0) + 1;
    kept.versions.push({ version, size: bytes.length, at: time(), bytes });
    kept.file = { ...kept.file, version, size: bytes.length, changed_at: time() };
    return kept.file;
  };
  const add = (path: string, body: string | Uint8Array<ArrayBuffer> = '', over = {}): SpaceFile => {
    const bytes = typeof body === 'string' ? text.encode(body) : body;
    next += 1;
    const file: SpaceFile = {
      id: `fil_${String(next).padStart(6, '0')}`,
      path,
      kind: kindOf(path),
      media_type: 'application/octet-stream',
      version: 0,
      size: 0,
      sha256: '',
      changed_at: '',
      changed_by: 'user',
      deleted_at: null,
      tags: [],
    };
    const kept: Kept = { file, versions: [], out: [], into: [] };
    files.set(file.id, kept);
    write(kept, bytes);
    kept.file = { ...kept.file, ...over };
    return kept.file;
  };

  const numbers = () => {
    const all = [...files.values()];
    return {
      kind: 'user',
      files: all.filter((one) => !one.file.deleted_at).length,
      bytes: all.flatMap((one) => one.versions).reduce((sum, one) => sum + one.size, 0),
      limit_bytes: limit,
      head,
      changed_at: null,
      template: { id: '', version: 0 },
    };
  };

  const list = (query: URLSearchParams) => {
    const prefix = query.get('prefix') ?? '';
    const kind = query.get('kind');
    const trash = query.get('trash') === '1';
    const most = Number(query.get('limit') ?? 50);
    const after = query.get('after');
    const found = [...files.values()]
      .map((one) => one.file)
      .filter(
        (file) =>
          (file.deleted_at !== null) === trash &&
          file.path.startsWith(prefix) &&
          (!kind || file.kind === kind) &&
          (!after || `${file.path} ${file.id}` > atob(after)),
      )
      .sort((a, b) => (`${a.path} ${a.id}` < `${b.path} ${b.id}` ? -1 : 1));
    const page = found.slice(0, most);
    const last = page.at(-1);
    const more = found.length > most && last;
    return json(200, { files: page, next_after: more ? btoa(`${last.path} ${last.id}`) : null });
  };

  /** A put by the id of its file, in the form of several changes. */
  const commits = async (ask: Ask) => {
    const form = await new Response(ask.body, { headers: ask.headers }).formData();
    const changes = JSON.parse(String(form.get('changes')));
    const [{ op, file: id, base, part, size }] = changes;
    const sent = form.get(part);
    if (changes.length !== 1 || op !== 'put' || !(sent instanceof Object)) {
      return refusal(400, 'invalid_request');
    }
    const bytes = new Uint8Array(await sent.arrayBuffer());
    if (bytes.length !== size) return refusal(400, 'invalid_request', { field: 'size' });
    const kept = files.get(id);
    if (!kept) return conflict(id, 0);
    if (kept.file.deleted_at || base !== kept.file.version) return conflict(id, kept.file.version);
    const file = write(kept, bytes);
    kept.out = kept.out.filter((one) => one.how !== 'stated');
    return json(200, { commit: head, files: [file] });
  };

  const about = (ask: Ask, name: string, what: string | undefined, query: URLSearchParams) => {
    const base = Number(ask.headers['odin-base']);
    if (name.startsWith('path:')) {
      const path = name.slice(5);
      if (ask.method !== 'PUT' || base !== 0) return refusal(400, 'invalid_request');
      const file = barred(path) ?? add(path, ask.body);
      return 'status' in file ? file : json(201, { commit: head, file });
    }
    const kept = files.get(name);
    if (!kept) return refusal(404, 'file_not_found');
    const done = () => json(200, { commit: head, file: kept.file });
    if (what === 'versions') {
      const versions = kept.versions.map(({ version, size, at }) => ({
        ...{ version, size, at, author: 'user', commit: version },
      }));
      return json(200, { versions });
    }
    if (what === 'move') {
      const body = JSON.parse(new TextDecoder().decode(ask.body));
      if (kept.file.deleted_at || body.base !== kept.file.version) {
        return conflict(name, kept.file.version);
      }
      const no = barred(body.path, name);
      if (no) return no;
      head += 1;
      kept.file = { ...kept.file, path: body.path };
      return done();
    }
    if (what === 'restore') {
      const body = JSON.parse(new TextDecoder().decode(ask.body));
      if (body.base !== kept.file.version) return conflict(name, kept.file.version);
      if (body.version !== undefined) {
        const old = kept.versions.find((one) => one.version === body.version);
        if (!old) return refusal(404, 'file_not_found');
        write(kept, old.bytes);
        return done();
      }
      if (!kept.file.deleted_at) return refusal(400, 'invalid_request');
      const no = barred(kept.file.path, name);
      if (no) return no;
      head += 1;
      kept.file = { ...kept.file, deleted_at: null };
      return done();
    }
    if (ask.method === 'DELETE') {
      const purge = query.get('purge') === 'true';
      if (base !== kept.file.version || (kept.file.deleted_at && !purge)) {
        return conflict(name, kept.file.version);
      }
      head += 1;
      if (purge) files.delete(name);
      else kept.file = { ...kept.file, deleted_at: time() };
      return json(200, { commit: head });
    }
    const version = Number(query.get('version') ?? kept.file.version);
    const found = kept.versions.find((one) => one.version === version);
    if (!found) return refusal(404, 'file_not_found');
    const range = /^bytes=0-(\d+)$/.exec(ask.headers['range'] ?? '');
    if (range && found.size === 0) return { status: 416 };
    return {
      status: range ? 206 : 200,
      headers: { 'content-type': 'text/html', 'odin-version': String(version) },
      body: range ? found.bytes.slice(0, Number(range[1]) + 1) : found.bytes,
    };
  };

  const answer = async (ask: Ask): Promise<Answer> => {
    asked.push(ask);
    const fault = faults.find((one) => one.of.test(`${ask.method} ${ask.url}`));
    const made = await fault?.answer(ask);
    if (made) return made;
    const [route = '', search = ''] = ask.url.split('?');
    const query = new URLSearchParams(search);
    const key = ask.headers['idempotency-key'];
    const before = key && repeats.get(key);
    if (before) return before;
    const parts = route
      .slice(BASE.length + 1)
      .split('/')
      .map(decodeURIComponent);
    const said = await (async () => {
      if (!route.startsWith(BASE)) return refusal(404, 'not_found');
      if (route === BASE) return json(200, numbers());
      if (parts[0] === 'files' && parts.length === 1) return list(query);
      if (parts[0] === 'files') return about(ask, parts[1]!, parts[2], query);
      if (parts[0] === 'commits') return commits(ask);
      if (parts[0] === 'export') return { status: 200, body: text.encode('archive') };
      if (parts[0] !== 'refs') return refusal(404, 'not_found');
      const kept = files.get(parts[1]!);
      if (!kept) return refusal(404, 'file_not_found');
      if (parts[2] === 'out') return json(200, { refs: kept.out, unread: [] });
      const refs = kept.into.map((file) => ({
        ...{ how: 'link', file, name: '', heading: '', broken: false, hidden: false },
      }));
      return json(200, { refs, next_after: null });
    })();
    if (key && said.status < 300) repeats.set(key, said);
    return said;
  };

  return {
    answer,
    asked,
    add,
    file: (id: string) => files.get(id)?.file,
    kept: (id: string) => files.get(id)!,
    /** The newest text of a file. */
    textOf: (id: string) => new TextDecoder().decode(files.get(id)?.versions.at(-1)?.bytes),
    /** Another tab or an application saves. */
    save: (id: string, body: string) => write(files.get(id)!, text.encode(body)),
    trash: (id: string) => {
      const kept = files.get(id)!;
      kept.file = { ...kept.file, deleted_at: time() };
    },
    drop: (id: string) => files.delete(id),
    room: (bytes: number) => (limit = numbers().bytes + bytes),
    /** Answers a request itself, until `fine`. Without an answer the usual one follows. */
    fault: (of: RegExp, made: (typeof faults)[number]['answer']) => {
      faults = [{ of, answer: made }, ...faults];
    },
    fine: () => (faults = []),
    sent: (of: RegExp) => asked.filter((one) => of.test(`${one.method} ${one.url}`)),
  };
}
