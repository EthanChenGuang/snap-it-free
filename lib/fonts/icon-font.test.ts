// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { usedIconNames } from '../../scripts/icon-names.mjs';

const ROOT = path.resolve(__dirname, '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.includes('.test.') ? [file] : [];
  });
}

describe('the icon font', () => {
  it('holds every icon the app names; after adding one run `node scripts/build-icon-font.mjs`', () => {
    const inFont = read('app/icon-font.css').match(/^ \* Icons: (.+)$/m)![1].split(' ');
    const used = usedIconNames(ROOT);
    expect(used.length).toBeGreaterThan(80);
    expect(used.filter((name) => !inFont.includes(name))).toEqual([]);
  });

  it('is part of the style sheet, so an icon name never shows as text and it works offline', () => {
    const css = read('app/icon-font.css');
    expect(css).toMatch(/src: url\(data:font\/woff2;base64,[\w+/=]{5000,40000}\)/);
    expect(css).not.toMatch(/url\((?!data:)/);
  });

  it('comes with its licence, and so does the text font', () => {
    expect(read('public/fonts/LICENSE-material-symbols.txt')).toContain('Apache License');
    expect(read('public/fonts/LICENSE-inter.txt')).toContain('SIL Open Font License');
  });
});

it('no page loads a font from Google or connects to Vinted in advance', () => {
  const offending = ['app', 'components', 'lib', 'hooks']
    .flatMap(sources)
    .filter((file) => /fonts\.(googleapis|gstatic)\.com|images1\.vinted\.net/.test(read(file)));
  expect(offending).toEqual([]);
});
