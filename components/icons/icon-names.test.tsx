import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { SymbolIcon } from '@/components/onboarding/SymbolIcon';
import { ICON_NAMES, type IconName } from '@/lib/icons/names';
import { Icon } from './Icon';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.includes('.test.') ? [file] : [];
  });
}
const app = ['app', 'components', 'lib', 'hooks'].flatMap(sources);
const filesWith = (pattern: RegExp) => app.filter((file) => pattern.test(read(file)));

afterEach(cleanup);

describe('the icon font', () => {
  it('holds exactly the listed icons; after a change of the list run `node scripts/build-icon-font.mjs`', () => {
    expect(read('app/icon-font.css').match(/^ \* Icons: (.+)$/m)![1].split(' ')).toEqual([...ICON_NAMES]);
  });

  it('is part of the style sheet', () => {
    const css = read('app/icon-font.css');
    expect(css).toMatch(/src: url\(data:font\/woff2;base64,[\w+/=]{5000,40000}\)/);
    expect(css).not.toMatch(/url\((?!data:)/);
  });

  it('comes with its licence, and so does the text font', () => {
    expect(read('public/fonts/LICENSE-material-symbols.txt')).toContain('Apache License');
    expect(read('public/fonts/LICENSE-inter.txt')).toContain('SIL Open Font License');
  });

  it('is used through <Icon> only, and nothing gets around the type of its names', () => {
    expect(filesWith(/material-symbols/).sort()).toEqual(['app/globals.css', 'app/icon-font.css', 'components/icons/Icon.tsx']);
    expect(filesWith(/\bas (unknown as )?IconName\b|<Icon\b[^>]*\bas any\b/)).toEqual([]);
  });

  it('shows the icon under its class, with the classes and attributes of the caller', async () => {
    const page = await render(<Icon name="search" className="text-h3" aria-hidden />);
    expect(page.innerHTML).toBe('<span class="material-symbols-outlined text-h3" aria-hidden="true">search</span>');
  });
});

it('no page loads a font from Google or connects to Vinted in advance', () => {
  expect(filesWith(/fonts\.(googleapis|gstatic)\.com|images1\.vinted\.net/)).toEqual([]);
});

/**
 * `npm run lint` checks this part: each line names an icon the font lacks in one of the ways found in review, and
 * must be a type error. A way that the compiler lets through makes `@ts-expect-error` itself an error.
 */
export function everyWayToNameAnIcon(x: boolean, list: { icon: IconName }[]): ReactNode[] {
  // @ts-expect-error 1. a function that returns the name
  const fromFunction = (): IconName => 'rocket_launch';
  // @ts-expect-error 2. an arrow function with a condition
  const fromArrow = (on: boolean): IconName => (on ? 'rocket_launch' : 'search');
  // @ts-expect-error 3. a list of pairs
  const pairs: [IconName, string][] = [['rocket_launch', 'a']];
  // @ts-expect-error 4. a list of names
  const names: IconName[] = ['search', 'rocket_launch'];
  // @ts-expect-error 5. a table of names
  const table: Record<string, IconName> = { a: 'rocket_launch' };
  // @ts-expect-error 6. a property
  const property: { icon: IconName } = { icon: 'rocket_launch' };
  // @ts-expect-error 7. a property with a condition
  const conditional: { icon: IconName } = { icon: x ? 'rocket_launch' : 'search' };
  // @ts-expect-error 8. an entry added later
  list.push({ icon: 'rocket_launch' });
  const Row = (_: { icon: IconName }) => null;
  const text: string = 'rocket_launch';
  const loose = ['rocket_launch'] as const;
  return [
    fromFunction(), fromArrow(x), pairs[0][0], names[0], table.a, property.icon, conditional.icon,
    // @ts-expect-error 9. the plain attribute
    <Icon key="9" name="rocket_launch" />,
    // @ts-expect-error 10. after another attribute
    <Icon key="10" className="text-h3" name="rocket_launch" />,
    // @ts-expect-error 11. a condition in the attribute
    <Icon key="11" name={x ? 'rocket_launch' : 'search'} />,
    // @ts-expect-error 12. an arrow function and a comparison inside the tag
    <Icon key="12" onClick={() => 1 < 2} name="rocket_launch" />,
    // @ts-expect-error 13. the name as text
    <Icon key="13" name="search">rocket_launch</Icon>,
    // @ts-expect-error 14. any text from a variable
    <Icon key="14" name={text} />,
    // @ts-expect-error 15. an entry of an untyped list
    <Icon key="15" name={loose[0]} />,
    // @ts-expect-error 16. the icon of the introduction
    <SymbolIcon key="16" className="a" name="rocket_launch" />,
    // @ts-expect-error 17. handed on by another component, with a condition
    <Row key="17" icon={x ? 'rocket_launch' : 'search'} />,
  ];
}
