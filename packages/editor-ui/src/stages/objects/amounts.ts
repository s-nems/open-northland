import { GOOD_WOOD } from '@open-northland/content/catalog/ids/economy/goods';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { harvestGoodByObjectName } from '@open-northland/content/map/resources';
import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type EditorTerrain, IN_SET, NO_OBJECT } from '@open-northland/editor/model';
import type { LandscapeKind } from '@open-northland/editor/objects';
import type { MeasuredObject, ObjectMeasure } from '@open-northland/editor/players';
import { authoredDepositUnits } from '@open-northland/world/game/sandbox/map-spawn';
import type { AmountSource } from '../../layers/amounts.js';
import type { CatalogueEntry } from './catalogue/entries.js';

/** The colour an amount takes by its resource, so a field of numbers reads at a glance. Editor design
 *  values; a resource without one stays white. */
const RESOURCE_TINTS: Readonly<Record<string, number>> = {
  stone: 0xd6d1c4,
  iron: 0xa8cdf0,
  gold: 0xffd75a,
  mud: 0xe0a66a,
};
export const FISH_TINT = 0x8fe3ff;
/** The tint of a number of no resource, as a herd's size. */
export const PLAIN_TINT = 0xffffff;

/** The glyph „Zasoby złóż” and the ghost badge draw for an infinite deposit. */
export const INFINITE_SYMBOL = '∞';

/** The tint of a deposit's resource. */
export function resourceTint(goodId: string): number {
  return RESOURCE_TINTS[goodId] ?? PLAIN_TINT;
}

/** What a deposit of `kind` at `level` holds as the game sizes it: a level of one of its states holds
 *  that share, and any other level, 0 included, the full deposit. */
export function depositUnits(kind: LandscapeKind, level: number): number {
  return level >= 1 && level <= kind.states
    ? authoredDepositUnits(kind.highest, level, kind.states)
    : kind.highest;
}

/** The landscape kinds a woodcutter fells, by name: those whose harvest gives wood. */
export function woodTrees(
  ir: ContentIr,
  goods: readonly { readonly id: string; readonly typeId: number }[],
): ReadonlySet<string> {
  const wood = goods.find((good) => good.typeId === GOOD_WOOD)?.id;
  const trees = new Set<string>();
  for (const [name, { goodId }] of harvestGoodByObjectName(ir)) if (goodId === wood) trees.add(name);
  return trees;
}

/**
 * What „Porównanie startów” makes of the catalogue's kinds: a kind of
 * `woodTrees` is a tree; a rock and a deposit hold the units of their good the game gives their level,
 * as „Zasoby złóż” writes them, a deposit's good by the game's name of it.
 */
export function objectMeasure(
  catalogue: readonly CatalogueEntry[],
  trees: ReadonlySet<string>,
): ObjectMeasure {
  const kinds = new Map<string, (level: number, infinite: boolean) => MeasuredObject>();
  for (const entry of catalogue) {
    if (entry.thing !== 'landscape') continue;
    const { kind, level } = entry;
    if (trees.has(kind.name)) kinds.set(kind.name, () => ({ column: 'trees' }));
    if (level.kind !== 'amount') continue;
    if (kind.section === 'rocks')
      kinds.set(kind.name, (at, infinite) => ({
        column: 'stone',
        units: infinite ? Infinity : depositUnits(kind, at),
      }));
    if (kind.section === 'deposits')
      kinds.set(kind.name, (at, infinite) => ({
        column: 'deposits',
        good: level.good,
        units: infinite ? Infinity : depositUnits(kind, at),
      }));
  }
  return (name, level, infinite) => kinds.get(name)?.(level, infinite);
}

/** How much each deposit of `terrain` holds and how many fish each shoal has: what „Zasoby złóż” writes
 *  beside them, tinted by resource. */
export function depositAmounts(terrain: EditorTerrain, catalogue: readonly CatalogueEntry[]): AmountSource {
  const deposits = new Map(
    catalogue.flatMap((entry) =>
      entry.thing === 'landscape' && entry.level.kind === 'amount'
        ? [[entry.kind.name, { kind: entry.kind, tint: resourceTint(entry.level.goodId) }]]
        : [],
    ),
  );
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  return (range, visit) => {
    const { lanes, names } = terrain;
    for (let hy = range.y0; hy <= range.y1; hy++) {
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const node = hy * nodeWidth + hx;
        const type = lanes.objectType[node] ?? NO_OBJECT;
        const deposit = type === NO_OBJECT ? undefined : deposits.get(names.objects[type] ?? '');
        if (deposit !== undefined)
          visit(
            hx,
            hy,
            lanes.objectInfinite[node] === IN_SET
              ? INFINITE_SYMBOL
              : depositUnits(deposit.kind, lanes.objectLevel[node] ?? 0),
            deposit.tint,
          );
      }
    }
    for (const { hx, hy, count } of terrain.fish) {
      if (hx >= range.x0 && hx <= range.x1 && hy >= range.y0 && hy <= range.y1)
        visit(hx, hy, count, FISH_TINT);
    }
  };
}
