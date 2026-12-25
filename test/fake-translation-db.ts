type Row = Record<string, unknown>;
export type FakeCall = { table: string; op: 'select' | 'insert' | 'update' | 'upsert' | 'delete'; payload?: Row; result?: Row[] };

const today = () => new Date().toISOString().slice(0, 10);
const plain = (value: unknown) => (value instanceof Date ? value.toISOString() : value);

/**
 * In-memory stand-in for the PostgREST features that automatic translation uses. Every call settles in a later
 * microtask, so parallel callers interleave as they do against a database. `hook` runs before a call and may fail it.
 */
export function fakeTranslationDb(seed: Record<string, Row[]> = {}, hook: (call: FakeCall) => string | { code: string; message: string } | void = () => {}) {
  const tables: Record<string, Row[]> = {
    listings: [],
    listing_events: [],
    translation_queue: [],
    translation_usage_log: [],
    ...seed,
    scraper_global_config: [
      {
        id: 1,
        auto_translate: true,
        translation_provider: 'openrouter',
        translations_today: 0,
        translations_reset_date: today(),
        daily_translation_cap: 500,
        ...seed.scraper_global_config?.[0],
      },
    ],
  };
  const calls: FakeCall[] = [];

  const embed = (table: string, row: Row): Row => {
    const queueOf = (listing: Row) => tables.translation_queue.find((entry) => entry.listing_id === listing.id) ?? null;
    if (table === 'listings') return { ...row, translation_queue: queueOf(row) };
    if (table !== 'listing_events') return { ...row };
    const listing = tables.listings.find((candidate) => candidate.id === row.listing_id);
    return { ...row, listings: listing ? { ...listing, translation_queue: queueOf(listing) } : null };
  };
  const at = (row: Row, path: string) =>
    path.split('.').reduce<unknown>((value, key) => (value as Row | null)?.[key], row) ?? null;

  function query(table: string, op: FakeCall['op'], payload?: Row) {
    const filters: ((row: Row) => boolean)[] = [];
    let limit = Infinity;
    let order: { column: string; ascending: boolean } | null = null;
    let returning = op === 'select';
    let single = false;

    const run = () => {
      const call: FakeCall = { table, op, payload };
      calls.push(call);
      const failure = hook(call);
      if (failure) return { data: null, error: typeof failure === 'string' ? { message: failure } : failure };
      if (op === 'insert') tables[table].push({ ...payload });
      if (op === 'upsert') {
        const known = tables[table].find((row) => row.listing_id === payload!.listing_id);
        if (known) Object.assign(known, payload);
        else tables[table].push({ ...payload });
      }
      if (op === 'insert' || op === 'upsert') return { data: null, error: null };

      const hits = tables[table].filter((row) => filters.every((keep) => keep(embed(table, row))));
      if (op === 'update') for (const row of hits) Object.assign(row, payload);
      if (op === 'delete') tables[table] = tables[table].filter((row) => !hits.includes(row));
      if (order) {
        const { column, ascending } = order;
        hits.sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
      }
      const data = hits.slice(0, limit).map((row) => embed(table, row));
      call.result = data;
      return { data: single ? (data[0] ?? null) : returning ? data : null, error: null };
    };

    const builder = {
      select: () => ((returning = true), builder),
      eq: (path: string, value: unknown) => (filters.push((row) => at(row, path) === value), builder),
      neq: (path: string, value: unknown) => (filters.push((row) => at(row, path) !== value), builder),
      gt: (path: string, value: string) => (filters.push((row) => String(at(row, path)) > String(plain(value))), builder),
      gte: (path: string, value: string) => (filters.push((row) => String(at(row, path)) >= String(plain(value))), builder),
      /** Only `column.is.null` conditions. */
      or: (conditions: string, options?: { referencedTable?: string }) => {
        const prefix = options?.referencedTable ? `${options.referencedTable}.` : '';
        const columns = conditions.split(',').map((condition) => prefix + condition.replace('.is.null', ''));
        filters.push((row) => columns.some((path) => at(row, path) === null));
        return builder;
      },
      order: (column: string, { ascending = true } = {}) => ((order = { column, ascending }), builder),
      limit: (count: number) => ((limit = count), builder),
      maybeSingle: () => ((single = true), builder),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
    };
    return builder;
  }

  const from = (table: string) => ({
    select: () => query(table, 'select'),
    insert: (payload: Row) => query(table, 'insert', payload),
    update: (payload: Row) => query(table, 'update', payload),
    upsert: (payload: Row) => query(table, 'upsert', payload),
    delete: () => query(table, 'delete'),
  });
  return {
    client: { from } as never,
    tables,
    calls,
    counter: () => tables.scraper_global_config[0].translations_today as number,
  };
}

export const FAKE_TRANSLATION = {
  title_en: 'Laptop', title_zh: '笔记本电脑', description_en: '', description_zh: '', category_en: 'IT', category_zh: '电脑',
};

/** What OpenRouter answers for a translation, or for a failure with the given status. */
export function openRouterAnswer(content: unknown = FAKE_TRANSLATION, status = 200): Response {
  const body =
    status === 200
      ? {
          choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
          usage: { prompt_tokens: 300, completion_tokens: 200 },
        }
      : { error: { code: status, message: String(content) } };
  return new Response(JSON.stringify(body), { status });
}

export function geminiAnswer(content: unknown = FAKE_TRANSLATION, status = 200): Response {
  const body =
    status === 200
      ? {
          candidates: [{ content: { parts: [{ text: JSON.stringify(content) }] } }],
          usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 200 },
        }
      : { error: { code: status, message: String(content) } };
  return new Response(JSON.stringify(body), { status });
}
