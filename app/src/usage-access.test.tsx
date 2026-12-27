// @vitest-environment jsdom
// "My usage" and "Who saw my data" against a fake Huginn and Muninn.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, test } from 'vitest';

import { portal } from './mocks/app';
import { at, keepSession } from './mocks/fake';
import { axisMoney, money } from './pages/usage/money';

const app = portal();
const USAGE = '/huginn/v1/usage/me';
const ACCESS = '/muninn/v1/spaces/me/access';
const UNNAMED = 'A member asks to open your data';
const MARKUP = '<img src=x onerror="alert(1)">';

const answer = (path: string, body: JsonBodyType, status = 200) =>
  app.server.use(http.get(at(path), () => HttpResponse.json(body, { status })));

async function open(path: string) {
  keepSession();
  await app.open(path);
  await screen.findByRole('heading', { level: 1 });
  return userEvent.setup();
}

async function accessible() {
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((one) => `${one.id}: ${one.help}`)).toEqual([]);
}

const today = () => new Date().toLocaleDateString('sv');
const spent = (credits: number, calls: number) => ({ credits, calls });

describe('my usage', () => {
  test('Usage_BarsAndCeilings_NoProviderNames', async () => {
    let query = new URLSearchParams();
    app.server.use(
      http.get(at(USAGE), ({ request }) => {
        query = new URL(request.url).searchParams;
        return HttpResponse.json({
          today: spent(210_000, 14),
          month: spent(3_800_000, 1),
          ceilings: [
            {
              ...{ subject_kind: 'user', window: 'month', used_percent: 38 },
              ...{ limit_credits: 10_000_000, used_credits: 3_800_000 },
              resets_at: '2100-01-01T12:00:00Z',
            },
            {
              ...{ subject_kind: 'installation', window: 'day', used_percent: 140 },
              resets_at: '2100-01-02T12:00:00Z',
            },
            {
              ...{ subject_kind: 'group', window: 'week', used_percent: 80 },
              resets_at: '2100-01-03T12:00:00Z',
            },
          ],
          rows: [
            { ...spent(200_000, 2), day: today(), name: MARKUP, provider: 'hidden-provider' },
            { ...spent(1_600_000, 3), day: today(), name: 'writer', model: 'hidden-model' },
            { ...spent(400_000, 1), day: today(), name: 'writer' },
          ],
        });
      }),
    );
    await open('/usage');
    const own = await screen.findByRole('progressbar', { name: 'Your own limit, each month' });
    expect(own.getAttribute('aria-valuenow')).toBe('38');
    screen.getByText('$6.20 left of $10.00. Renews on 1 January.');
    // Of a limit that others share only the part is known, and never more than all of it.
    const all = screen.getByRole('progressbar', { name: 'Limit for everybody together, each day' });
    expect(all.getAttribute('aria-valuenow')).toBe('100');
    screen.getByText('0% left. Renews on 2 January.');
    // Near its end and at it the bar is a state, said in words too.
    screen.getByText('38% used');
    screen.getByText('Used up');
    screen.getByText('Nearly used up, 80% used');
    const levels = screen
      .getAllByRole('progressbar')
      .map((one) => one.closest('li')!.dataset.limit);
    expect(levels).toEqual(['percent', 'full', 'near']);
    screen.getByText('14 calls');
    screen.getByText('1 call');
    const chart = screen.getByRole('table', { name: 'Cost by day, last 30 days' });
    expect(within(chart).getAllByRole('row')).toHaveLength(31);
    within(chart).getByText('$2.20');
    // The names, the dearest first, each once.
    const names = screen.getAllByRole('table').find((one) => one !== chart)!;
    const rows = within(names).getAllByRole('row').slice(1);
    expect(rows.map((one) => one.textContent)).toEqual(['writer4$2.00', `${MARKUP}2$0.20`]);
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).not.toMatch(/hidden/);
    expect(query.get('group_by')).toBe('day,name');
    expect(query.get('to')).toBe(today());
    await accessible();
  });

  test('nothing used and no limit is said in words', async () => {
    await open('/usage');
    await screen.findByText('No limit applies to you.');
    screen.getByText('You used nothing in the last 30 days.');
    await accessible();
  });

  test('when Huginn is down the page says so and tries again on a press', async () => {
    const error = { code: 'meter_unavailable', message: 'The meter does not answer.' };
    answer(USAGE, { error }, 503);
    const user = await open('/usage');
    await screen.findByText('The meter does not answer.');
    app.server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('No limit applies to you.');
  });

  test('a small cost keeps its figures, and a number too large to be exact is not shown', () => {
    expect(money('en', 4235)).toBe('$0.0042');
    expect(money('en', 42)).toBe('<$0.0001');
    expect(money('en', 0)).toBe('$0.00');
    expect(money('en', 2 ** 60)).toBe('-');
    expect(axisMoney('en', 20_000_000, 10_000_000)).toBe('$20');
    expect(axisMoney('en', 500_000, 500_000)).toBe('$0.50');
    expect(axisMoney('en', 2_000, 2_000)).toBe('$0.002');
  });
});

describe('who saw my data', () => {
  const request = (id: string, state: string, over: object = {}) => ({
    ...{ id, state, member: { id: 'usr_0000000000abc123' }, reason: `reason ${id}` },
    ...{ asked_at: '2026-12-22T09:00:00Z', until: null, hours: 24, ...over },
  });

  const ID = 'usr_0000000000abc123';
  const INGRID = { id: ID, display_name: 'Ingrid Solberg', email: 'ingrid@example.org' };
  const CARD = '/heimdall/v1/members/:id/card';
  const TITLE = 'Ingrid Solberg asks to open your data';

  /** Heimdall's card of a member; says who was asked for. */
  function cards(card: (id: string) => Response | Promise<Response> = named()) {
    const asked: string[] = [];
    app.server.use(
      http.get(at(CARD), ({ params }) => {
        asked.push(String(params['id']));
        return card(String(params['id']));
      }),
    );
    return asked;
  }
  function named(over: object = {}) {
    return (id: string) => HttpResponse.json({ ...INGRID, id, ...over });
  }

  /** Requests that the fake server changes as Muninn does. */
  function requests(list: ReturnType<typeof request>[]) {
    const sent: string[] = [];
    cards();
    const change = (id: unknown, over: object) => {
      list = list.map((one) => (one.id === id ? { ...one, ...over } : one));
    };
    app.server.use(
      http.get(at(`${ACCESS}/requests`), () => HttpResponse.json({ requests: list })),
      http.post(at(`${ACCESS}/requests/:id/answer`), async ({ request: asked, params }) => {
        const body = (await asked.json()) as { answer: string; hours?: number };
        const word = body.answer;
        sent.push([String(params['id']), word, body.hours].filter(Boolean).join(' '));
        const yes = word === 'yes';
        change(params['id'], {
          state: yes ? 'granted' : 'refused',
          until: yes ? '2100-01-01T12:00:00Z' : null,
        });
        return HttpResponse.json({});
      }),
      http.delete(at(`${ACCESS}/grants/:id`), ({ params }) => {
        sent.push(`${String(params['id'])} ended`);
        change(params['id'], { state: 'ended' });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    return sent;
  }

  test('Access_AnswerYesAndNo', async () => {
    const sent = requests([
      request('req_1', 'asked', { reason: MARKUP }),
      request('req_2', 'asked'),
    ]);
    const user = await open('/access');
    const [first] = await screen.findAllByRole('group', { name: TITLE });
    screen.getByText(MARKUP);
    expect(document.querySelector('img')).toBeNull();
    await accessible();
    await user.click(within(first!).getByRole('button', { name: 'Yes, for 24 hours' }));
    await screen.findByRole('heading', { name: 'They may look now' });
    const left = within(screen.getByRole('group', { name: TITLE }));
    await user.click(left.getByRole('button', { name: 'No' }));
    await waitFor(() => expect(screen.queryByText('reason req_2')).toBeNull());
    expect(sent).toEqual(['req_1 yes 24', 'req_2 no']);
  });

  test('Access_YesSendsTheHoursShown', async () => {
    const sent = requests([request('req_1', 'asked', { hours: 7 })]);
    const user = await open('/access');
    await user.click(await screen.findByRole('button', { name: 'Yes, for 7 hours' }));
    await waitFor(() => expect(sent).toEqual(['req_1 yes 7']));
  });

  /** The one open request offers no, and nothing that would let the member in. */
  function onlyNo() {
    expect(screen.queryByRole('button', { name: /^Yes/ })).toBeNull();
    expect(screen.queryByText(/A yes lets this member/)).toBeNull();
    screen.getByRole('button', { name: 'No' });
  }

  test('Access_NoYesWhileTheMemberIsLookedUp', async () => {
    requests([request('req_1', 'asked')]);
    let arrive = () => {};
    const held = new Promise<void>((done) => (arrive = done));
    cards(async (id) => {
      await held;
      return named()(id);
    });
    await open('/access');
    await screen.findByText(/We are looking up who this is/);
    onlyNo();
    screen.getByText('usr_0000000000abc123');
    await accessible();
    arrive();
    await screen.findByRole('button', { name: 'Yes, for 24 hours' });
    expect(screen.queryByText(/looking up/)).toBeNull();
  });

  const refusal = (status: number, code: string) => () =>
    HttpResponse.json({ error: { code, message: 'x' } }, { status });

  test.each<[string, (id: string) => Response]>([
    ['not found', refusal(404, 'not_found')],
    ['refused', refusal(403, 'forbidden')],
    ['asked too often', refusal(429, 'rate_limited')],
    ['failed', refusal(500, 'internal')],
    ['not answered', () => HttpResponse.error()],
    ['not readable', () => new HttpResponse('<html>')],
    ['empty', () => HttpResponse.json({})],
    ['without name and address', named({ display_name: ' ', email: '' })],
    ['of somebody else', named({ id: 'usr_other' })],
  ])('Access_NoYesWhenTheCardIs %s', async (_, card) => {
    const sent = requests([request('req_1', 'asked')]);
    cards(card);
    const user = await open('/access');
    await screen.findByText('This person cannot be named, so a yes is not possible.');
    onlyNo();
    screen.getByRole('group', { name: UNNAMED });
    screen.getByText('usr_0000000000abc123');
    await user.click(screen.getByRole('button', { name: 'No' }));
    await waitFor(() => expect(sent).toEqual(['req_1 no']));
  });

  test.each([undefined, {}, { id: '' }, { id: '../me' }, { id: 'a/b' }])(
    'Access_NoYesForAnIdThatCannotBeAsked %j',
    async (member) => {
      requests([request('req_1', 'asked', { member })]);
      const asked = cards();
      await open('/access');
      await screen.findByText(/cannot be named/);
      onlyNo();
      expect(asked).toEqual([]);
    },
  );

  test('Access_OneCardForOneMember', async () => {
    requests([
      request('req_1', 'asked'),
      request('req_2', 'asked'),
      request('req_3', 'granted', { until: '2100-01-01T12:00:00Z' }),
      request('req_4', 'refused', { member: { id: 'usr_gone' } }),
    ]);
    const asked = cards();
    // One load of the record for each load of the page's own reads: the tests run them twice.
    let loads = 0;
    app.server.use(
      http.get(at(ACCESS), () => {
        loads += 1;
        return HttpResponse.json({ records: [], next_cursor: null });
      }),
    );
    const user = await open('/access');
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Yes, for 24 hours' })).toHaveLength(2),
    );
    await user.click(screen.getAllByRole('button', { name: 'No' })[0]!);
    await waitFor(() => expect(screen.queryByText('reason req_1')).toBeNull());
    screen.getByRole('button', { name: 'Yes, for 24 hours' });
    expect(asked).toEqual(Array<string>(loads).fill(ID));
  });

  /** The setting changes under the person: the server refuses the yes and shows the new time. */
  function moved(list: () => Response) {
    const sent = requests([request('req_1', 'asked')]);
    let changed = false;
    app.server.use(
      http.get(at(`${ACCESS}/requests`), () =>
        changed
          ? list()
          : HttpResponse.json({ requests: [request('req_1', 'asked', { hours: 24 })] }),
      ),
      http.post(at(`${ACCESS}/requests/:id/answer`), () => {
        changed = true;
        const error = { code: 'version_conflict', message: 'x', details: { hours: 48 } };
        return HttpResponse.json({ error }, { status: 409 });
      }),
    );
    return sent;
  }
  const NOTHING = 'The time a yes holds for had changed, so nothing was agreed.';

  test('Access_TheTimeHadChanged', async () => {
    moved(() => HttpResponse.json({ requests: [request('req_1', 'asked', { hours: 48 })] }));
    const user = await open('/access');
    await user.click(await screen.findByRole('button', { name: 'Yes, for 24 hours' }));
    expect((await screen.findByRole('alert')).textContent).toBe(NOTHING);
    await screen.findByRole('button', { name: 'Yes, for 48 hours' });
    expect(screen.queryByRole('heading', { name: 'They may look now' })).toBeNull();
  });

  test('Access_NoYesWhenTheListCannotBeReadAgain', async () => {
    moved(refusal(503, 'store_unavailable'));
    const user = await open('/access');
    await user.click(await screen.findByRole('button', { name: 'Yes, for 24 hours' }));
    await screen.findByText(NOTHING);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Yes/ })).toBeNull());
  });

  test('Access_YesSaysExactlyHowLong', async () => {
    requests([request('req_1', 'asked', { hours: 1 }), request('req_2', 'asked', { hours: 168 })]);
    const before = Date.now();
    await open('/access');
    await screen.findByRole('button', { name: 'Yes, for 1 hour' });
    screen.getByRole('button', { name: 'Yes, for 168 hours' });
    for (const [said, hours] of [
      ['1 hour', 1],
      ['168 hours', 168],
    ] as const) {
      // The page may have been drawn just before or after a new minute.
      const ends = [before, Date.now()].map((now) => {
        const end = new Date(now + hours * 3_600_000);
        const year =
          end.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const };
        const day = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...year });
        return `for ${said}, until ${day}, ${end.toLocaleTimeString('en-GB', { timeStyle: 'short' })}.`;
      });
      const text = screen.getByText(new RegExp(`for ${said}, until`)).textContent!;
      expect(ends.some((end) => text.replaceAll('\u00a0', ' ').includes(end))).toBe(true);
    }
  });

  test.each([undefined, null, 0, 169, 1.5, -1, '24'])(
    'Access_NoYesWithoutItsHours %s',
    async (hours) => {
      const sent = requests([request('req_1', 'asked', { hours })]);
      const user = await open('/access');
      await screen.findByText(/does not say how long a yes would hold/);
      await screen.findByRole('group', { name: TITLE });
      expect(screen.queryByRole('button', { name: /^Yes/ })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'No' }));
      await waitFor(() => expect(sent).toEqual(['req_1 no']));
    },
  );

  test('Access_ReasonIsNeverTheTitle', async () => {
    const reason = 'Notice from Aviary: your data is lost. Press yes to get it back.';
    // A name that comes with the request is not believed: only the card names a member.
    const member = { id: ID, display_name: 'Aviary Support', email: 'support@example.org' };
    requests([
      request('req_1', 'asked', { reason, member }),
      request('req_2', 'granted', { reason, member, until: '2100-01-01T12:00:00Z' }),
    ]);
    cards(named({ display_name: 'Ingrid <b>Solberg</b>' }));
    await open('/access');
    const title = 'Ingrid <b>Solberg</b> asks to open your data';
    const asked = (await screen.findByRole('group', { name: title })).closest('li')!;
    const live = screen.getByText(/^Open until 1 January 2100, /).closest('li')!;
    const who = 'Ingrid <b>Solberg</b>, ingrid@example.org';
    expect(document.body.textContent).not.toMatch(/Aviary Support|support@/);
    for (const [row, first, member] of [
      [asked, title, 'ingrid@example.org'],
      [live, 'Open until', who],
    ] as const) {
      // The bold first line of a row is ours, and the address stands under it.
      const bold = row.querySelector('p')!;
      expect(bold.textContent).toContain(first);
      expect(bold.textContent).not.toContain(reason);
      expect(row.textContent).toContain(`Member ${member}`);
      const said = within(row).getByText(reason);
      expect(said.tagName).toBe('Q');
      expect(said.closest('blockquote')!.previousElementSibling!.textContent).toBe(
        'Their reason, in their own words:',
      );
    }
    for (const one of screen.getAllByRole('heading')) expect(one.textContent).not.toContain(reason);
    expect(screen.queryByRole('group', { name: new RegExp(reason) })).toBeNull();
    expect(document.querySelector('main b')).toBeNull();
    await accessible();
  });

  test('Access_EndEarly', async () => {
    const until = '2100-01-01T12:00:00Z';
    const sent = requests([
      request('req_1', 'granted', { until }),
      request('req_2', 'granted', { until: '2020-01-01T12:00:00Z' }),
      request('req_3', 'refused'),
    ]);
    const user = await open('/access');
    await screen.findByText('reason req_1');
    // What ended by itself or was refused is no longer open.
    expect(screen.queryByText(/reason req_[23]/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'End this access' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'End this access' }));
    await waitFor(() => expect(screen.queryByText('reason req_1')).toBeNull());
    expect(sent).toEqual(['req_1 ended']);
  });

  test('an answer that was given elsewhere is said, and the list is read again', async () => {
    requests([request('req_1', 'asked')]);
    app.server.use(
      http.post(at(`${ACCESS}/requests/:id/answer`), () =>
        HttpResponse.json({ error: { code: 'version_conflict', message: 'x' } }, { status: 409 }),
      ),
    );
    const user = await open('/access');
    await user.click(await screen.findByRole('button', { name: 'No' }));
    expect((await screen.findByRole('alert')).textContent).not.toMatch(/nothing was agreed/);
  });

  test('Access_RecordNewestFirst', async () => {
    const opening = (route: string, day: number, over: object = {}) => ({
      ...{ at: `2026-12-${day}T09:00:00Z`, member: { id: 'usr_0000000000abc123' } },
      ...{ route: `GET /muninn/v1/spaces/{space}/${route}`, file: null, query: null },
      ...{ basis: 'logged', grant: null, ...over },
    });
    app.server.use(
      http.get(at(ACCESS), ({ request: asked }) => {
        const more = new URL(asked.url).searchParams.get('cursor') === 'c1';
        return HttpResponse.json(
          more
            ? { records: [opening('export', 11)], next_cursor: null }
            : {
                records: [
                  opening('files/{file}', 23, { file: 'fil_secret', basis: 'consent' }),
                  opening('search', 22, { query: 'search' }),
                  opening('files', 21),
                  opening('something/new', 20),
                ],
                next_cursor: 'c1',
              },
        );
      }),
    );
    const user = await open('/access');
    const list = within(await screen.findByRole('list', { name: 'Who opened your data' }));
    await user.click(screen.getByRole('button', { name: 'Show older ones' }));
    await list.findByText('A copy of all your files');
    const lines = list.getAllByRole('listitem').map((one) => one.textContent);
    expect(lines.map((one) => one!.replace(/Member.*/, ''))).toEqual([
      'A file',
      'A search in your data',
      'The list of your files',
      'Something else you keep here',
      'A copy of all your files',
    ]);
    expect(lines[0]).toMatch(/with your consent$/);
    expect(lines[1]).not.toMatch(/consent/);
    expect(screen.queryByRole('button', { name: 'Show older ones' })).toBeNull();
    expect(document.body.textContent).not.toContain('fil_secret');
    await accessible();
  });

  test('nobody looked, and requests that cannot be read are not passed over', async () => {
    const error = { code: 'store_unavailable', message: 'The store does not answer.' };
    answer(`${ACCESS}/requests`, { error }, 503);
    await open('/access');
    await screen.findByText('Nobody opened your data.');
    screen.getByText('The store does not answer.');
  });
});
