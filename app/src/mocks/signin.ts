// Heimdall's routes of signing in, answered by msw as its description (api/heimdall.yaml) says.
import { http, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';

import { at } from './fake';

export interface Call {
  method: string;
  path: string;
  body: unknown;
  authorization: string | null;
}

export type Route = (body: unknown) => Response | Promise<Response>;

export const transaction = (over: Record<string, unknown> = {}) => ({
  transaction: 'txn_1',
  mode: 'oidc',
  state: 'first_factor',
  ways: { password: true, email_code: false, passkey: false, providers: [] },
  client: { id: 'cli_draupnir', name: 'Portal' },
  registration: 'open',
  // One that asks for consent is not first-party, and Heimdall says where it returns to.
  ...(over['state'] === 'consent' && {
    client: { id: 'cli_app', name: 'App', redirect_host: 'app.example' },
  }),
  ...over,
});

export const json = (body: Record<string, unknown>) => () => HttpResponse.json(body);
export const none = () => new HttpResponse(null, { status: 204 });
export const refusal =
  (status: number, code: string, details?: unknown, headers: Record<string, string> = {}) =>
  () =>
    HttpResponse.json(
      { error: { code, message: `server says ${code}`, request_id: 'req_1', details } },
      { status, headers },
    );

export const REDIRECT = 'https://app.example/callback?code=c&state=s';

/** Routes are keyed as "POST /signin/password". Every call of them is recorded. */
export function heimdall(server: SetupServer, routes: Record<string, Route>) {
  const calls: Call[] = [];
  const table: Record<string, Route> = {
    'GET /signin/transaction/txn_1': json(transaction()),
    'POST /signin/finish': json({ redirect_to: REDIRECT }),
    ...routes,
  };
  server.use(
    http.all(at('/heimdall/v1/*'), async ({ request }) => {
      const path = new URL(request.url).pathname.replace('/heimdall/v1', '');
      const route = table[`${request.method} ${path}`];
      if (!route) return undefined;
      const body: unknown = request.method === 'POST' ? await request.json() : undefined;
      calls.push({
        method: request.method,
        path,
        body,
        authorization: request.headers.get('authorization'),
      });
      return route(body);
    }),
  );
  return {
    calls,
    table,
    order: () => calls.map((one) => `${one.method} ${one.path}`),
    count: (key: string) => calls.filter((one) => `${one.method} ${one.path}` === key).length,
  };
}
