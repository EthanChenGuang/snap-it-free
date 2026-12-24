import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const RENDERS_MAP = /^import (?!type\b)\w+.* from 'react-map-gl\/maplibre'/m;
const SETS_WORKER_URL = /^import '@\/lib\/map\/maplibreWorker'/m;

const mapComponents = ['app', 'components']
  .flatMap((dir) =>
    readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).map((file) =>
      path.join(dir, file),
    ),
  )
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => ({ file, source: readFileSync(path.join(root, file), 'utf8') }))
  .filter(({ source }) => RENDERS_MAP.test(source));

// Without the worker URL the bundled map starts its worker from the page URL and stays blank.
describe('components that render a MapLibre map', () => {
  it('finds the map components', () => {
    expect(mapComponents.length).toBeGreaterThan(0);
  });

  it.each(mapComponents)('$file sets the MapLibre worker URL itself', ({ source }) => {
    expect(source).toMatch(SETS_WORKER_URL);
  });
});
