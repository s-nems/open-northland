import type { MapNode } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { ObjectKind } from '../ports/index.js';
import type { FitContext } from './fit.js';

type Unit = ScriptDocument['units'][number];

/** What keeps a unit off a node the ground itself would take it on: a kind of landscape object, a
 *  landscape object of no known kind, a building's walls or margin, another unit standing there, the
 *  editor's placement rule (a door, a settler shut in), or a take the host does not name. */
export type Block = ObjectKind | 'object' | 'building' | 'unit' | 'rule' | 'unnamed';

export const BLOCK_WORDS: Readonly<Record<Block, string>> = {
  tree: 'trees',
  bush: 'bushes',
  mushroom: 'mushrooms',
  crop: 'crops',
  meadow: 'meadow plants',
  rock: 'rocks',
  deposit: 'deposits',
  good: 'goods on the ground',
  chest: 'chests',
  wall: 'walls of a palisade',
  decor: 'decorations',
  effect: 'effects',
  other: 'other objects',
  object: 'landscape objects',
  building: "another building's walls or margin",
  unit: 'a unit standing there',
  rule: "the editor's placement rule (a door, or a settler shut in)",
  unnamed: 'something the host does not name',
};

/** A block as an answer names it on one node: the object by its name, the unit by its id. */
export interface NamedBlock {
  readonly block: Block;
  readonly name: string | null;
  readonly unit: Unit | null;
}

/** The block of `unit`, a unit standing in the way: a building, or any other unit. */
const unitBlock = (unit: Unit): NamedBlock => ({
  block: unit.kind === 'building' ? 'building' : 'unit',
  name: null,
  unit,
});

/** What takes node `at` of `context`'s ground, named as far as the host names it; `by` is the unit the
 *  editor's placement names in the way, which wins. */
export function blockAt(context: FitContext, at: MapNode, by?: Unit): NamedBlock {
  if (by !== undefined) return unitBlock(by);
  const taker = context.ground.taker?.(at.hx, at.hy) ?? null;
  if (taker === null) {
    // A unit holds the node it stands on without taking it in the host's ground.
    const standing = context.owned.near(at).find((each) => each.hx === at.hx && each.hy === at.hy);
    return standing === undefined ? { block: 'unnamed', name: null, unit: null } : unitBlock(standing);
  }
  if (taker.kind === 'object')
    return { block: context.objectKind?.(taker.name) ?? 'object', name: taker.name, unit: null };
  const unit = context.owned
    .near(taker.at)
    .find((each) => each.hx === taker.at.hx && each.hy === taker.at.hy);
  return unit === undefined ? { block: 'unnamed', name: null, unit: null } : unitBlock(unit);
}

/** `trees 300, another building's walls or margin 41`: counts most first, ties by word. */
export function blockCounts(counts: ReadonlyMap<Block, number>): string {
  return [...counts]
    .map(([block, count]) => [BLOCK_WORDS[block], count] as const)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([words, count]) => `${words} ${count}`)
    .join(', ');
}
