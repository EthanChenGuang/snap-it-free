import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const NAME = /['"]([a-z0-9_]+)['"]/g;
/** Where the app names an icon. The last one is for lists such as `HOW_ICONS = [...]` and `sourceIcons = {...}`. */
const PLACES = [
  /material-symbols-outlined[^>]*?>\s*([^<]*)/g,
  /\bicon\s*[:=]\s*(\{?\s*['"][a-z0-9_]+['"])/g,
  /<SymbolIcon\s+name=("[a-z0-9_]+")/g,
  /(?:_ICONS\w*|Icons)\b[^=\n]*=\s*([[{][^\]}]*)/g,
];

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [file] : [];
  });
}

/** Every icon name in the source code, sorted. */
export function usedIconNames(root) {
  const names = new Set();
  for (const file of ['app', 'components', 'lib', 'hooks'].flatMap((dir) => sources(path.join(root, dir)))) {
    const text = readFileSync(file, 'utf8');
    for (const place of PLACES) {
      for (const [, found] of text.matchAll(place)) {
        const bare = found.trim();
        if (/^[a-z0-9_]+$/.test(bare)) names.add(bare);
        // `state === 'loading' ? 'sync' : 'check'` names two icons, not three.
        else for (const [, name] of bare.replace(/[!=]==?\s*['"][^'"]*['"]/g, '').matchAll(NAME)) names.add(name);
      }
    }
  }
  return [...names].sort();
}
