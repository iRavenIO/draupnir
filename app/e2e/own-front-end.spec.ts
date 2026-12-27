// The sample of docs/own-front-end.md in place of the portal, on the program of the container. Before it
// stands an entry as in an installation: one address, where /heimdall and /odin are answered by a Heimdall
// made up here from its contract, and everything else by the front end. It needs Go, no stack and no build.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { answerOf, brands } from './brands';

const root = join(import.meta.dirname, '../..');
const guide = readFileSync(join(root, 'docs/own-front-end.md'), 'utf8');

/** The routes the guide names, as "GET /path/{id}". */
const named = [
  ...new Set(
    [...guide.matchAll(/`(GET|POST|PATCH|DELETE) (\/(?:heimdall|odin)\/[^`?\s]+)`/g)].map(
      ([, method, path]) => `${method} ${path}`,
    ),
  ),
];
const isNamed = (call: string) =>
  named.some((one) => new RegExp(`^${one.replace(/\{\w+\}/g, '[^/]+')}$`).test(call));

const PASSWORD = 'a made-up password';
const CODE = '48291357';
const EMAIL = 'ada@example.org';

/** Heimdall's side, by its contract (api/heimdall.yaml): what a front end cannot get around. */
function heimdall() {
  const calls: string[] = [];
  let mailed: unknown;
  let txn: { id: string; browser: string; state: string; query: URLSearchParams } | undefined;
  let code: string | undefined;
  let session: string | undefined;
  let held: string | undefined;
  const world = { calls, returnTo: undefined as string | undefined };

  const answer = async (request: IncomingMessage, response: ServerResponse, origin: string) => {
    const url = new URL(request.url ?? '/', origin);
    const call = `${request.method} ${url.pathname}`;
    calls.push(call);
    let raw = '';
    for await (const part of request) raw += String(part);
    const cookies = request.headers.cookie ?? '';
    const cookie = (name: string) => new RegExp(`(?:^|; )${name}=([^;]+)`).exec(cookies)?.[1];
    const setting = (name: string, value: string) =>
      `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax`;
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const refuse = (status: number, name: string) =>
      json({ error: { code: name, message: name, request_id: 'req_1' } }, status);
    const go = (to: string, set: string) => {
      response.writeHead(302, { Location: to, 'Set-Cookie': set });
      response.end();
    };
    const show = () =>
      json({
        transaction: txn?.id,
        mode: 'oidc',
        state: txn?.state,
        ways: { password: true, email_code: true, passkey: false, providers: [] },
        client: { id: 'cli_draupnir', name: 'Aviary' },
        registration: 'closed',
        scopes: [],
      });

    if (call === 'GET /odin/v1/brand') {
      return json({ ...answerOf(brands[0]), logo_url: '', logo_dark_url: '' });
    }
    if (call === 'GET /heimdall/authorize') {
      const query = url.searchParams;
      const good =
        query.get('client_id') === 'cli_draupnir' &&
        query.get('redirect_uri') === `${origin}/callback` &&
        query.get('response_type') === 'code' &&
        query.get('code_challenge_method') === 'S256' &&
        /^[\w-]{43}$/.test(query.get('code_challenge') ?? '');
      if (!good) return refuse(400, 'invalid_request');
      const browser = randomUUID();
      const known = held !== undefined && cookie('__Host-odin_sso') === held;
      txn = { id: `txn_${randomUUID()}`, browser, state: known ? 'ready' : 'first_factor', query };
      return go(`${origin}/signin?txn=${txn.id}`, setting('__Host-odin_txn', browser));
    }
    if (call.startsWith('GET /heimdall/v1/signin/transaction/')) {
      const mine =
        txn && url.pathname.endsWith(`/${txn.id}`) && cookie('__Host-odin_txn') === txn.browser;
      return mine ? show() : refuse(410, 'transaction_expired');
    }
    if (call.startsWith('POST /heimdall/v1/signin/')) {
      if (request.headers.origin !== origin) return refuse(403, 'forbidden');
      const body = JSON.parse(raw) as Record<string, unknown>;
      const takes = (...names: string[]) =>
        Object.keys(body).sort().join() === ['transaction', ...names].sort().join();
      if (!txn || body['transaction'] !== txn.id || cookie('__Host-odin_txn') !== txn.browser) {
        return refuse(410, 'transaction_expired');
      }
      const now = txn;
      const pass = (good: boolean) => {
        if (!good) return refuse(401, 'invalid_credentials');
        now.state = 'ready';
        return show();
      };
      const way = url.pathname.replace('/heimdall/v1/signin/', '');
      if (way === 'password' && takes('email', 'password')) {
        return pass(body['email'] === EMAIL && body['password'] === PASSWORD);
      }
      if (way === 'email-code/send' && takes('email')) {
        mailed = body['email'];
        response.writeHead(204);
        return response.end();
      }
      if (way === 'email-code/verify' && takes('code')) {
        return pass(mailed === EMAIL && body['code'] === CODE);
      }
      if (way === 'finish' && takes() && now.state === 'ready') {
        code = randomUUID();
        held = randomUUID();
        response.setHeader('Set-Cookie', setting('__Host-odin_sso', held));
        const back = new URLSearchParams({ code, state: now.query.get('state') ?? '' });
        return json({ redirect_to: world.returnTo ?? `${origin}/callback?${back}` });
      }
    }
    if (call === 'POST /heimdall/token') {
      const form = new URLSearchParams(raw);
      const proof = createHash('sha256').update(form.get('code_verifier') ?? '');
      const good =
        code !== undefined &&
        form.get('code') === code &&
        form.get('grant_type') === 'authorization_code' &&
        form.get('client_id') === 'cli_draupnir' &&
        form.get('redirect_uri') === `${origin}/callback` &&
        proof.digest('base64url') === txn?.query.get('code_challenge');
      code = undefined;
      if (!good) return json({ error: 'invalid_grant' }, 401);
      session = randomUUID();
      const tokens = { access_token: `at-${session}`, refresh_token: `rt-${session}` };
      return json({ ...tokens, token_type: 'Bearer', expires_in: 600 });
    }
    if (call === 'POST /heimdall/revoke') {
      if (new URLSearchParams(raw).get('token') === `rt-${session}`) session = undefined;
      return json({});
    }
    if (call === 'GET /heimdall/logout') {
      held = undefined;
      return go(`${origin}/signed-out`, '__Host-odin_sso=; Path=/; Max-Age=0; HttpOnly; Secure');
    }
    if (call.startsWith('GET /heimdall/v1/me')) {
      if (!session || request.headers.authorization !== `Bearer at-${session}`) {
        return refuse(401, 'invalid_token');
      }
      if (url.pathname === '/heimdall/v1/me') {
        return json({ id: 'usr_1', email: EMAIL, display_name: 'Ada <b>Berg</b>' });
      }
      if (url.pathname === '/heimdall/v1/me/sessions') {
        const client = { id: 'cli_draupnir', name: 'Aviary' };
        return json({
          sessions: [
            { id: 'ses_1', client, ua: 'Chrome on macOS', current: true },
            { id: 'ses_2', client, ua: 'Firefox on Windows', current: false },
          ],
        });
      }
    }
    return refuse(404, 'not_found');
  };
  return { world, answer, open: () => session !== undefined };
}

let folder = '';
let files: ChildProcess | undefined;
let entry: Server | undefined;
let origin = '';
let server: ReturnType<typeof heimdall>;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  folder = mkdtempSync(join(tmpdir(), 'own-front-end-'));
  const program = join(folder, 'serve');
  const built = spawnSync('go', ['build', '-o', program, '.'], {
    cwd: join(root, '../yggdrasil/serve'),
    env: { ...process.env, GOWORK: 'off' },
    encoding: 'utf8',
  });
  expect(built.status, built.stderr).toBe(0);
  // Only the folder of the files is another one than the portal's.
  const flags = [`-files=${join(root, 'sample')}`, '-base=/'];
  const pages = spawn(program, [...flags, '-listen=127.0.0.1:0', '-internal=127.0.0.1:0']);
  files = pages;
  const behind = await new Promise<string>((resolve, reject) => {
    pages.once('exit', (status) => reject(new Error(`serve ended with ${status}`)));
    pages.stdout.on('data', (line) => {
      const address = /"public":"([^"]+)"/.exec(String(line))?.[1];
      if (address) resolve(`http://${address}`);
    });
  });
  const made = createServer((request, response) => {
    void (async () => {
      const path = request.url ?? '/';
      if (/^\/(heimdall|odin|huginn|saga|muninn)\//.test(path)) {
        await server.answer(request, response, origin);
        return;
      }
      const page = await fetch(behind + path);
      const headers = Object.fromEntries(page.headers);
      // The body is read already, so its length and packing are no longer those of the answer.
      delete headers['content-encoding'];
      delete headers['content-length'];
      response.writeHead(page.status, headers);
      response.end(Buffer.from(await page.arrayBuffer()));
    })().catch(() => response.destroy());
  });
  entry = made;
  await new Promise<void>((ready) => made.listen(0, '127.0.0.1', ready));
  origin = `http://127.0.0.1:${(made.address() as AddressInfo).port}`;
});
test.afterAll(() => {
  entry?.closeAllConnections();
  entry?.close();
  files?.kill('SIGTERM');
  if (folder) rmSync(folder, { recursive: true, force: true });
});

let faults: string[];
test.beforeEach(async ({ page }) => {
  server = heimdall();
  faults = [];
  page.on('pageerror', (error) => faults.push(error.message));
  page.on('request', (request) => {
    if (!request.url().startsWith(`${origin}/`)) faults.push(`asks ${request.url()}`);
  });
  await page.exposeFunction('broke', (what: string) => faults.push(what));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const { broke } = window as unknown as { broke: (what: string) => void };
      broke(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
});
test.afterEach(() => {
  // A route the sample needs and the guide does not name fails here.
  expect(server.world.calls.filter((one) => !isNamed(one))).toEqual([]);
  expect(faults).toEqual([]);
});

async function begin(page: Page) {
  await page.goto(origin);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Aviary' })).toBeVisible();
}
async function password(page: Page, value: string) {
  const form = page.locator('form').first();
  await form.getByLabel('Email').fill(EMAIL);
  await form.getByLabel('Password').fill(value);
  await form.getByRole('button', { name: 'Sign in' }).click();
}
async function signedIn(page: Page) {
  // Markup in a name stays text.
  await expect(page.getByRole('heading', { name: 'Ada <b>Berg</b>' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText([
    'Chrome on macOS, Aviary, this session',
    'Firefox on Windows, Aviary',
  ]);
  expect(page.url()).toBe(`${origin}/`);
}

test('the guide names only routes that the contract has', () => {
  expect(named.length).toBeGreaterThan(30);
  const contract = ['heimdall', 'odin'].flatMap((product) => {
    let path = '';
    const lines = readFileSync(join(root, `api/${product}.yaml`), 'utf8').split('\n');
    return lines.flatMap((line) => {
      path = /^ {2}(\/\S+):$/.exec(line)?.[1] ?? path;
      const method = /^ {4}(get|post|patch|delete):$/.exec(line)?.[1];
      return method ? [`${method.toUpperCase()} ${path}`] : [];
    });
  });
  expect(named.filter((one) => !contract.includes(one))).toEqual([]);
  expect(isNamed('GET /heimdall/v1/members')).toBe(false);
});

test('signs in by password through the sample, and out', async ({ page }) => {
  await begin(page);
  await password(page, 'not the password');
  await expect(page.getByRole('alert')).toHaveText(
    'The address, the password or the code is wrong.',
  );
  await expect(page.getByLabel('Password')).toHaveValue('');
  await password(page, PASSWORD);
  await signedIn(page);

  // No token is written anywhere. After a reload the browser's own sign-in answers, with no question.
  expect(await page.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0);
  await page.reload();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signedIn(page);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  expect(server.open()).toBe(false);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Aviary' })).toBeVisible();
});

test('signs in by a mailed code, with the same words for an unknown address', async ({ page }) => {
  const ask = async (address: string) => {
    await begin(page);
    const form = page.locator('form').nth(1);
    await form.getByLabel('Email').fill(address);
    await form.getByRole('button', { name: 'Mail me a code' }).click();
    await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
    return page.getByRole('main').innerText();
  };
  const unknown = await ask('nobody@example.org');
  expect(await ask(EMAIL)).toBe(unknown);
  await page.getByLabel('Code from the mail').fill(CODE);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signedIn(page);
});

test('does not follow an address that is none to return to', async ({ page }) => {
  server.world.returnTo = 'javascript:document.title="run"';
  await begin(page);
  await password(page, PASSWORD);
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(page).toHaveTitle('Aviary');
});
