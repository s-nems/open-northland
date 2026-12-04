import type { ContentPort, DisplayedContent } from '../ports/index.js';
import { NEAREST_COUNT, similarity } from '../words/index.js';

/** The fewest letters a word part matches the start of another part with: a shorter stem says little.
 *  An agent design value. */
const MIN_STEM = 3;
/** What splits a content name or a guess into word parts. */
const PART_BREAKS = /[\s_-]+/;
/** How much an equal part weighs beside a part that only shares its stem. */
const EQUAL_PART = 2;
const STEM_PART = 1;

const partsOf = (name: string): readonly string[] =>
  name
    .toLowerCase()
    .split(PART_BREAKS)
    .filter((part) => part !== '');

/** How two word parts match: equal, one the stem of the other (`sword`, `swordsman`), or not. */
function partMatch(a: string, b: string): number {
  if (a === b) return EQUAL_PART;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= MIN_STEM && long.startsWith(short) ? STEM_PART : 0;
}

/** How many of `written`'s parts match a part of `name`, an equal part weighing more. */
const sharedParts = (written: readonly string[], name: readonly string[]): number =>
  written.reduce((sum, part) => sum + Math.max(0, ...name.map((each) => partMatch(part, each))), 0);

/** How a guess is matched beside the names themselves: the current name of a renamed one, and the
 *  English name the game shows for each. */
export interface NearestOptions {
  readonly renamed?: string;
  display?(name: string): string | undefined;
  readonly count?: number;
}

/**
 * The `count` content names of `pool` nearest to `written`, nearest first: the current name of a renamed
 * one, then the names sharing the most word parts with it or with their English name (`sword` of
 * `swordsman` finds every `*_sword_*`, `fighter` finds the Shortsword Fighter), then by their letters.
 */
export function nearestContent(
  written: string,
  pool: readonly string[],
  { renamed, display, count = NEAREST_COUNT }: NearestOptions = {},
): string[] {
  const parts = partsOf(written);
  return pool
    .map((name, order) => {
      const shown = display?.(name);
      return {
        name,
        order,
        current: name === renamed,
        shared: Math.max(
          sharedParts(parts, partsOf(name)),
          shown === undefined ? 0 : sharedParts(parts, partsOf(shown)),
        ),
        near: Math.max(similarity(written, name), shown === undefined ? 0 : similarity(written, shown)),
      };
    })
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) || b.shared - a.shared || b.near - a.near || a.order - b.order,
    )
    .slice(0, count)
    .map(({ name }) => name);
}

/** How a content name of `kind` reads in an answer: `soldier_sword_short (Shortsword Fighter)`, or the
 *  slug alone where the game names it not. */
export function shownName(content: ContentPort, kind: DisplayedContent | undefined, slug: string): string {
  const shown = kind === undefined ? undefined : content.displayName?.(kind, slug);
  return shown === undefined || shown === '' ? slug : `${slug} (${shown})`;
}

/** `Nearest: a (A), b (B).`, the content names of `pool` nearest to `written`; what a refusal says
 *  for a pool of none. */
export function nearestNames(
  content: ContentPort,
  kind: DisplayedContent | undefined,
  written: string,
  pool: readonly string[],
  renamed?: string,
): string {
  if (pool.length === 0) return 'The data pack has none.';
  const display = kind === undefined ? undefined : (name: string) => content.displayName?.(kind, name);
  const near = nearestContent(written, pool, {
    ...(renamed === undefined ? {} : { renamed }),
    ...(display === undefined ? {} : { display }),
  });
  return `Nearest: ${near.map((name) => shownName(content, kind, name)).join(', ')}.`;
}
