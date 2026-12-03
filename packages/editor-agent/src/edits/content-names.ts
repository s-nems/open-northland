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

/**
 * The `count` content names of `pool` nearest to `written`, nearest first: the current name of a renamed
 * one, then the names sharing the most word parts with it (`sword` of `swordsman` finds every
 * `*_sword_*`), then by their letters.
 */
export function nearestContent(
  written: string,
  pool: readonly string[],
  renamed?: string,
  count = NEAREST_COUNT,
): string[] {
  const parts = partsOf(written);
  return pool
    .map((name, order) => ({
      name,
      order,
      current: name === renamed,
      shared: sharedParts(parts, partsOf(name)),
      near: similarity(written, name),
    }))
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) || b.shared - a.shared || b.near - a.near || a.order - b.order,
    )
    .slice(0, count)
    .map(({ name }) => name);
}
