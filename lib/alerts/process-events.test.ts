import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();

vi.mock('@/lib/notifications/web-push', async (original) => ({
  ...(await original<object>()),
  sendMatchNotification: async (_client: unknown, device: { user_id: string }, payload: { title: string; body: string }) =>
    push(device.user_id, payload),
}));

const { processPendingListingEvents } = await import('./process-events');

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
type Call = { table: string; op: 'select' | 'update' | 'upsert'; rows: number };
type Hook = (call: Call, tables: Tables) => string | void;

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

/** In-memory stand-in for the few PostgREST features the job uses. `hook` runs before a call and may fail it. */
function fakeSupabase(seed: Tables, hook: Hook = () => {}) {
  const tables: Tables = {
    listing_events: [], alerts: [], alert_matches: [], profiles: [], user_notification_prefs: [], subscriptions: [],
    push_subscriptions: ['user-1', 'user-2', 'guest'].map((user_id) => ({ id: `device-${user_id}`, user_id })),
    ...seed,
  };
  const calls: Call[] = [];
  let longest = 0;

  function query(table: string, op: Call['op'], payload?: Row | Row[]) {
    const filters: ((row: Row) => boolean)[] = [];
    let window: [number, number] = [0, 999];
    let returning = op === 'select';
    const run = () => {
      const hits = tables[table].filter((row) => filters.every((keep) => keep(row))).slice(window[0], window[1] + 1);
      const call = { table, op, rows: op === 'upsert' ? (payload as Row[]).length : hits.length };
      calls.push(call);
      const message = hook(call, tables);
      if (message) return { data: null, error: { message } };
      if (op === 'update') for (const row of hits) Object.assign(row, payload);
      if (op === 'upsert') {
        const key = (row: Row) => `${row.user_id}|${row.alert_id}|${row.listing_id}`;
        const known = new Set(tables[table].map(key));
        tables[table].push(...(payload as Row[]).filter((row) => !known.has(key(row))));
      }
      return { data: returning ? hits.map((row) => ({ ...row })) : null, error: null };
    };
    const builder = {
      select: () => ((returning = true), builder),
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), builder),
      in: (column: string, values: unknown[]) => ((longest = Math.max(longest, values.length)), filters.push((row) => values.includes(row[column])), builder),
      order: () => builder,
      range: (from: number, to: number) => ((window = [from, Math.min(to, from + 999)]), builder),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
    };
    return builder;
  }

  const from = (table: string) => ({
    select: () => query(table, 'select'),
    update: (payload: Row) => query(table, 'update', payload),
    upsert: (payload: Row[]) => query(table, 'upsert', payload),
  });
  return { client: { from } as never, tables, calls, longestList: () => longest };
}

let nextId = 0;
function event(listing: Row = {}): Row {
  nextId += 1;
  const id = `listing-${nextId}`;
  return {
    id: `event-${nextId}`,
    listing_id: id,
    status: 'pending',
    listings: {
      id, title: 'Divano gratis', title_en: null, title_zh: null, source: 'subito', zone: 'mestre_marghera', city: 'venezia',
      lat: null, lng: null, status: 'active', posted_at: ago(5), expires_at: ago(-1000), ...listing,
    },
  };
}
const alert = (over: Row = {}): Row => ({ id: 'alert-1', user_id: 'user-1', keyword: 'divano', zone: null, enabled: true, ...over });
const english = { user_id: 'user-1', language: 'en' };
const statuses = (tables: Tables) => tables.listing_events.map((row) => row.status);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a single match', () => {
  it('is pushed in the language of the person', async () => {
    const pending = event();
    const { client, tables } = fakeSupabase({ listing_events: [pending], alerts: [alert()], profiles: [english] });

    expect(await processPendingListingEvents(client)).toEqual({ processed: 1, matches: 1, pushes: 1, stoppedEarly: false, waiting: 0 });

    expect(push.mock.calls).toEqual([
      ['user-1', { title: 'Divano gratis', body: expect.stringContaining('New free item'), url: `/listing/${pending.listing_id}#match` }],
    ]);
    expect(tables.alert_matches).toEqual([{ user_id: 'user-1', alert_id: 'alert-1', listing_id: pending.listing_id }]);
    expect(statuses(tables)).toEqual(['processed']);
  });

  it('falls back to Chinese without a profile', async () => {
    const { client } = fakeSupabase({
      listing_events: [event()],
      alerts: [alert({ keyword: null, zone: 'mestre_marghera' })],
    });
    await processPendingListingEvents(client);
    expect(push.mock.calls[0][1].body).toContain('新的免费物品');
  });

  it('is found by a keyword in the language of the person', async () => {
    const { client } = fakeSupabase({
      listing_events: [event({ title_en: 'Free sofa', title_zh: '免费沙发' })],
      alerts: [alert({ keyword: 'sofa' }), alert({ id: 'alert-2', user_id: 'user-2', keyword: '沙发' })],
      profiles: [english],
    });
    await processPendingListingEvents(client);
    expect(push.mock.calls.map((call) => [call[0], call[1].title])).toEqual([
      ['user-1', 'Free sofa'],
      ['user-2', '免费沙发'],
    ]);
  });

  it('is found by an alert whose city is kept in the keyword', async () => {
    const { client, tables } = fakeSupabase({
      listing_events: [event(), event({ zone: null, city: 'padova', lat: 45.41, lng: 11.88 })],
      alerts: [alert({ keyword: '@city:venice@divano' })],
    });
    await processPendingListingEvents(client);
    expect(tables.alert_matches).toHaveLength(1);
  });
});

describe('who gets a push', () => {
  const dnd = (start: string, end: string) => [{ user_id: 'user-1', dnd_enabled: true, quiet_start: start, quiet_end: end }];

  it('nobody in their quiet hours; the match is kept', async () => {
    const { client, tables } = fakeSupabase({
      listing_events: [event()],
      alerts: [alert()],
      user_notification_prefs: dnd('00:00', '00:00'),
    });
    expect(await processPendingListingEvents(client)).toMatchObject({ processed: 1, matches: 1, pushes: 0 });
    expect(tables.alert_matches).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
  });

  it('only subscribers with the hard paywall on; every match is kept', async () => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
    const { client, tables } = fakeSupabase({
      listing_events: [event()],
      alerts: [alert(), alert({ id: 'alert-2', user_id: 'guest' })],
      subscriptions: [{ user_id: 'user-1', status: 'active', current_period_end: '2099-01-01T00:00:00.000Z' }],
    });
    await processPendingListingEvents(client);
    expect(push.mock.calls.map((call) => call[0])).toEqual(['user-1']);
    expect(tables.alert_matches.map((row) => row.user_id).sort()).toEqual(['guest', 'user-1']);
  });
});

describe('no flood', () => {
  it('reaches every device of a person, and counts nobody without one', async () => {
    const { client } = fakeSupabase({
      listing_events: [event()],
      alerts: [alert(), alert({ id: 'alert-2', user_id: 'no-device' })],
      push_subscriptions: [{ id: 'phone', user_id: 'user-1' }, { id: 'laptop', user_id: 'user-1' }],
    });
    expect(await processPendingListingEvents(client)).toMatchObject({ matches: 2, pushes: 1 });
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('sends one summary for several matches, about the newest listing', async () => {
    const newest = event({ title: 'Divano letto', posted_at: ago(1) });
    const { client, tables } = fakeSupabase({
      listing_events: [event(), newest, event()],
      alerts: [alert(), alert({ id: 'alert-2', keyword: 'div' })],
      profiles: [english],
    });
    expect(await processPendingListingEvents(client)).toMatchObject({ matches: 6, pushes: 1 });
    expect(push.mock.calls).toEqual([
      ['user-1', { title: 'Divano letto', body: '3 new matches', url: '/settings#matches' }],
    ]);
    expect(statuses(tables)).toEqual(['processed', 'processed', 'processed']);
  });

  it('keeps the match but sends nothing for a listing older than 48 hours', async () => {
    const { client, tables } = fakeSupabase({
      listing_events: [event({ posted_at: ago(49) }), event({ posted_at: ago(47) })],
      alerts: [alert()],
      profiles: [english],
    });
    await processPendingListingEvents(client);
    expect(tables.alert_matches).toHaveLength(2);
    expect(push.mock.calls.map((call) => call[1].body)).toEqual([expect.stringContaining('New free item')]);
  });

  it.each([
    ['claimed', { status: 'claimed' }],
    ['hidden', { status: 'hidden' }],
    ['past its end date', { expires_at: ago(1) }],
    ['without a place', { zone: null, city: null }],
    ['in a city but without coordinates', { zone: null, lat: null, lng: null }],
  ])('drops a listing that is %s', async (_name, listing) => {
    const { client, tables } = fakeSupabase({ listing_events: [event(listing)], alerts: [alert()] });
    expect(await processPendingListingEvents(client)).toEqual({ processed: 1, matches: 0, pushes: 0, stoppedEarly: false, waiting: 0 });
    expect(tables.alert_matches).toEqual([]);
    expect(push).not.toHaveBeenCalled();
  });
});

describe('many people or matches', () => {
  it('reads people in groups, so that no address gets too long', async () => {
    const people = Array.from({ length: 400 }, (_, index) => `person-${index}`);
    const { client, longestList } = fakeSupabase({
      listing_events: [event()],
      alerts: people.map((user_id) => alert({ id: `alert-${user_id}`, user_id })),
      push_subscriptions: people.map((user_id) => ({ id: user_id, user_id })),
    });
    expect(await processPendingListingEvents(client)).toMatchObject({ matches: 400, pushes: 400 });
    expect(longestList()).toBeLessThanOrEqual(150);
  });

  it('reads more alerts than fit in one answer', async () => {
    const alerts = Array.from({ length: 1001 }, (_, index) => alert({ id: `alert-${index}`, keyword: index === 1000 ? 'divano' : 'x' }));
    const { client } = fakeSupabase({ listing_events: [event()], alerts });
    expect(await processPendingListingEvents(client)).toMatchObject({ matches: 1, pushes: 1 });
  });

  it('goes on past a full page of events that wait for their push', async () => {
    const { client, tables } = fakeSupabase({ listing_events: Array.from({ length: 1100 }, () => event()), alerts: [alert()] });
    expect(await processPendingListingEvents(client)).toEqual({ processed: 1100, matches: 1100, pushes: 1, stoppedEarly: false, waiting: 0 });
    expect(new Set(statuses(tables))).toEqual(new Set(['processed']));
  });
});

describe('a backlog', () => {
  const backlog = (size: number, matching = 0) =>
    Array.from({ length: size }, (_, index) => event(index < matching ? {} : { title: 'Tavolo' }));

  it('is worked off in one run with few calls', async () => {
    const { client, tables, calls } = fakeSupabase({ listing_events: backlog(1200, 3), alerts: [alert()] });
    expect(await processPendingListingEvents(client)).toEqual({ processed: 1200, matches: 3, pushes: 1, stoppedEarly: false, waiting: 0 });
    expect(new Set(statuses(tables))).toEqual(new Set(['processed']));
    expect(calls.length).toBeLessThanOrEqual(18);
  });

  it('stops at the time budget, still pushes what it matched, and leaves the rest pending', async () => {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { client, tables } = fakeSupabase({ listing_events: backlog(1200, 3), alerts: [alert()] }, (call) => {
      if (call.table === 'listing_events' && call.op === 'select') now += 45_000;
    });
    expect(await processPendingListingEvents(client)).toEqual({ processed: 1000, matches: 3, pushes: 1, stoppedEarly: true, waiting: 0 });
    expect(statuses(tables).filter((status) => status === 'pending')).toHaveLength(200);

    vi.mocked(Date.now).mockRestore();
    push.mockClear();
    expect(await processPendingListingEvents(client)).toEqual({ processed: 200, matches: 0, pushes: 0, stoppedEarly: false, waiting: 0 });
    expect(push).not.toHaveBeenCalled();
  });
});

describe('an interrupted or repeated run', () => {
  const seed = () => ({ listing_events: [event(), event({ title: 'Tavolo' })], alerts: [alert()] });

  it('sends nothing twice', async () => {
    const { client, tables } = fakeSupabase(seed());
    await processPendingListingEvents(client);
    await processPendingListingEvents(client);
    expect(push).toHaveBeenCalledTimes(1);
    expect(tables.alert_matches).toHaveLength(1);
  });

  it.each([
    ['storing the matches', 'alert_matches', 'upsert'],
    ['marking events', 'listing_events', 'update'],
  ])('leaves events pending when %s fails, and the next run sends the push', async (_name, table, op) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const { client, tables } = fakeSupabase(seed(), (call) =>
      broken && call.table === table && call.op === op ? 'connection lost' : undefined,
    );
    await processPendingListingEvents(client);
    expect(push).not.toHaveBeenCalled();
    expect(tables.listing_events[0].status).toBe('pending');

    broken = false;
    await processPendingListingEvents(client);
    expect(push).toHaveBeenCalledTimes(1);
    expect(tables.alert_matches).toHaveLength(1);
    expect(statuses(tables)).toEqual(['processed', 'processed']);
  });

  it('changes nothing when the alerts or the languages cannot be read', async () => {
    for (const table of ['alerts', 'profiles']) {
      const { client, tables } = fakeSupabase(seed(), (call) => (call.table === table ? 'connection lost' : undefined));
      await expect(processPendingListingEvents(client)).rejects.toThrow('connection lost');
      expect(statuses(tables)).toEqual(['pending', 'pending']);
    }
  });

  it.each(['push_subscriptions', 'user_notification_prefs', 'subscriptions'])('leaves the matched events pending when %s cannot be read', async (table) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
    const subscriptions = [{ user_id: 'user-1', status: 'active', current_period_end: '2099-01-01T00:00:00.000Z' }];
    const { client, tables } = fakeSupabase({ ...seed(), subscriptions }, (call) => (call.table === table ? 'connection lost' : undefined));
    await expect(processPendingListingEvents(client)).rejects.toThrow('connection lost');
    expect(statuses(tables)).toEqual(['pending', 'processed']);
  });

  it('sends no push for events another run took in the meantime', async () => {
    const { client, tables } = fakeSupabase(seed(), (call, all) => {
      if (call.table === 'alert_matches') for (const row of all.listing_events) row.status = 'processed';
    });
    await processPendingListingEvents(client);
    expect(push).not.toHaveBeenCalled();
    expect(tables.alert_matches).toHaveLength(1);
  });
});

describe('a listing that is not translated yet', () => {
  const chinese = alert({ keyword: '电脑' });
  const computer = (over: Row = {}, hours = 1): Row => ({ ...event({ title: 'Computer portatile', ...over }), created_at: ago(hours) });
  const wait = { waitForTranslation: true };

  it('waits for a later run, which then sends one push', async () => {
    const pending = computer();
    const { client, tables } = fakeSupabase({ listing_events: [pending], alerts: [chinese] });
    expect(await processPendingListingEvents(client, wait)).toMatchObject({ processed: 0, matches: 0, waiting: 1 });
    expect(statuses(tables)).toEqual(['pending']);

    Object.assign(pending.listings as Row, { title_en: 'Laptop', title_zh: '笔记本电脑' });
    expect(await processPendingListingEvents(client, wait)).toMatchObject({ processed: 1, matches: 1, pushes: 1, waiting: 0 });
    await processPendingListingEvents(client, wait);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('is pushed at once to whoever matches the original title', async () => {
    const { client, tables } = fakeSupabase({ listing_events: [computer()], alerts: [chinese, alert({ id: 'alert-2', user_id: 'user-2', keyword: 'computer' })] });
    expect(await processPendingListingEvents(client, wait)).toMatchObject({ processed: 1, pushes: 1, waiting: 0 });
    expect(statuses(tables)).toEqual(['processed']);
  });

  it.each([
    ['after 24 hours', computer({}, 25), wait],
    ['when translation is switched off', computer(), {}],
    ["for a person's own post", computer({ source: 'ugc' }), wait],
    ['when the listing is gone', computer({ status: 'claimed' }), wait],
    ['once translated', computer({ title_en: 'Table', title_zh: '桌子' }), wait],
  ])('does not wait %s', async (_name, pending, options) => {
    const { client, tables } = fakeSupabase({ listing_events: [pending], alerts: [chinese] });
    expect(await processPendingListingEvents(client, options)).toMatchObject({ processed: 1, waiting: 0 });
    expect(statuses(tables)).toEqual(['processed']);
  });

  it('does not hide the events behind a full page of waiting ones', async () => {
    const { client } = fakeSupabase({ listing_events: [...Array.from({ length: 1000 }, () => computer()), event()], alerts: [alert()] });
    expect(await processPendingListingEvents(client, wait)).toMatchObject({ processed: 1, matches: 1, pushes: 1, waiting: 1000 });
  });
});
