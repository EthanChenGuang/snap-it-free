// Local stand-in for the Supabase REST API, for the verify-snap-it-free journeys when no publishable key is available.
// Usage: node fixture-supabase.mjs [port=54321]. Listings are invented; nothing remote is contacted; writes are refused.
import http from 'node:http';

const port = Number(process.argv[2] ?? 54321);
const DAY = 86_400_000;
const CITIES = [
  ['venezia', 45.44, 12.33, 90], ['padova', 45.41, 11.88, 50], ['milano', 45.46, 9.19, 60], ['roma', 41.9, 12.5, 40],
  ['firenze', 43.77, 11.25, 15], ['napoli', 40.85, 14.26, 15], ['perugia', 43.11, 12.39, 10], ['torino', 45.07, 7.68, 20],
  ['prato', 43.88, 11.1, 10], ['bologna', 44.49, 11.34, 15], ['brescia', 45.54, 10.22, 10], ['genova', 44.41, 8.93, 10],
  ['verona', 45.44, 10.99, 15],
];
const ITEMS = [
  ['Libri vari', 'Assorted books', '各类书籍', 'libri-riviste'],
  ['Divano grigio', 'Grey sofa', '灰色沙发', 'arredamento-casalinghi'],
  ['Giacca invernale', 'Winter jacket', '冬季外套', 'abbigliamento-accessori'],
];
const now = Date.now();
const rows = [];
for (const [city, lat, lng, count] of CITIES) {
  for (let i = 0; i < count; i += 1) {
    const n = rows.length + 1;
    const [it, en, zh, category] = ITEMS[i % ITEMS.length];
    const hex = n.toString(16).padStart(12, '0');
    rows.push({
      id: `f1c70000-0000-4000-8000-${hex}`, source: 'subito', title: `${it} ${n}`, title_en: `${en} ${n}`, title_zh: `${zh} ${n}`,
      description: `${it}, da ritirare.`, description_en: `${en}, pickup only.`, description_zh: `${zh}，自取。`,
      photo_url: `https://images.sbito.it/api/v1/sbt-ads-images-pro/images/fixture-${n}?rule=card-mobile-new-small-2x-auto`,
      photo_urls: null, external_url: `https://www.subito.it/fixture/annuncio-${n}.htm`, lat, lng, zone: null, city, region: null,
      category, category_en: null, category_zh: null, posted_at: new Date(now - ((n * 7919) % 1000) / 1000 * 9 * DAY - 60_000).toISOString(),
      expires_at: new Date(now + 60 * DAY).toISOString(), status: 'active', appeal_score: (n % 5) + 1,
    });
  }
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const list = (value) => value.slice(1, -1).split(',').map((v) => v.replace(/^"|"$/g, ''));
const OPS = {
  eq: (a, b) => String(a) === b, neq: (a, b) => String(a) !== b, gte: (a, b) => a >= b, lte: (a, b) => a <= b, gt: (a, b) => a > b,
  lt: (a, b) => a < b, in: (a, b) => list(b).includes(String(a)), is: (a, b) => String(a) === b,
};
function matches(row, column, expression) {
  const negate = expression.startsWith('not.');
  const rest = negate ? expression.slice(4) : expression;
  const dot = rest.indexOf('.');
  const op = OPS[rest.slice(0, dot)];
  if (!op) throw new Error(`unsupported filter ${column}=${expression}`);
  const [a, b] = [row[column], rest.slice(dot + 1)];
  const hit = /_at$/.test(column) ? op(Date.parse(a), Date.parse(b)) : op(a, b);
  return negate ? !hit : hit;
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { ...CORS, 'content-type': 'application/json', ...headers });
    res.end(req.method === 'HEAD' || body === null ? undefined : JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') return send(204, null);
  if (url.pathname.startsWith('/auth/v1/')) return send(401, { message: 'no session' });
  // Migration 044 is not applied, so its function is missing here too; callers use their fallback.
  if (url.pathname.startsWith('/rest/v1/rpc/')) return send(404, { code: 'PGRST202', message: 'function not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(403, { message: 'read-only fixture' });
  if (url.pathname !== '/rest/v1/listings_public') return send(200, [], { 'content-range': '*/0' });
  try {
    let found = rows;
    for (const [key, value] of url.searchParams) {
      if (!['select', 'order', 'limit', 'offset'].includes(key)) found = found.filter((row) => matches(row, key, value));
    }
    found = [...found].sort((a, b) => b.posted_at.localeCompare(a.posted_at) || b.id.localeCompare(a.id));
    const total = found.length;
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const page = found.slice(offset, offset + Number(url.searchParams.get('limit') ?? 1000));
    if ((req.headers.accept ?? '').includes('vnd.pgrst.object')) {
      return page.length === 1 ? send(200, page[0]) : send(406, { code: 'PGRST116', message: `${page.length} rows` });
    }
    return send(200, page, { 'content-range': `${page.length ? `${offset}-${offset + page.length - 1}` : '*'}/${total}` });
  } catch (error) {
    console.error(error.message);
    return send(400, { message: error.message });
  }
}).listen(port, '127.0.0.1', () => console.log(`fixture API on 127.0.0.1:${port}, ${rows.length} listings`));
