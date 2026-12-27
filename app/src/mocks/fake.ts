// A fake Heimdall and Odin, answered by msw.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

import { REFRESH_KEY } from '../auth/oidc';

export const at = (path: string) => `${window.location.origin}${path}`;

const part = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

type Answer = () => Response | Promise<Response>;

export function fake() {
  const json = (body: Record<string, unknown>) => () => HttpResponse.json(body);
  const defaults = () => ({
    install: json({ state: 'installed', version: '1.0.0' }) as Answer,
    brand: json({}) as Answer,
    portal: json({}) as Answer,
    me: json({}) as Answer,
  });
  const answers = defaults();
  const asked: string[] = [];
  const saved: unknown[] = [];
  const count = (path: string, answer: () => Answer) =>
    http.get(at(path), () => {
      asked.push(path);
      return answer()();
    });
  const server = setupServer(
    count('/odin/v1/install', () => answers.install),
    count('/odin/v1/brand', () => answers.brand),
    count('/odin/v1/portal', () => answers.portal),
    count('/heimdall/v1/me', () => answers.me),
    count('/heimdall/v1/me/passkeys', () => json({ passkeys: [] })),
    count('/heimdall/v1/me/identities', () => json({ identities: [] })),
    count('/heimdall/v1/me/sessions', () => json({ sessions: [] })),
    count('/huginn/v1/usage/me', () =>
      json({ today: { credits: 0, calls: 0 }, month: { credits: 0, calls: 0 }, ceilings: [] }),
    ),
    count('/muninn/v1/spaces/me/access', () => json({ records: [], next_cursor: null })),
    count('/muninn/v1/spaces/me/access/requests', () => json({ requests: [] })),
    http.patch(at('/heimdall/v1/me'), async ({ request }) => {
      saved.push(await request.json());
      return HttpResponse.json({});
    }),
    http.post(at('/heimdall/token'), () => {
      asked.push('/heimdall/token');
      return HttpResponse.json({
        access_token: `${part({ alg: 'ES256' })}.${part({ sub: 'usr_1' })}.sig`,
        token_type: 'Bearer',
        expires_in: 600,
        refresh_token: 'refresh-1',
        id_token: `${part({ alg: 'ES256' })}.${part({ sub: 'usr_1' })}.sig`,
      });
    }),
  );
  return {
    server,
    answers,
    asked,
    saved,
    reset: () => {
      server.resetHandlers();
      Object.assign(answers, defaults());
      asked.length = 0;
      saved.length = 0;
    },
  };
}

/** As a tab that already holds a refresh token. */
export const keepSession = () => window.sessionStorage.setItem(REFRESH_KEY, 'refresh-0');
