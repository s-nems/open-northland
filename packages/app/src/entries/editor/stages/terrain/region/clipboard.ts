import {
  halfTurnedRegion,
  mirroredRegion,
  quarterTurnedRegion,
  type Region,
} from '@open-northland/editor/model';

/** How the clipboard's region lies against the way it was copied: as the exact layouts, or turned a
 *  quarter clockwise from one of them, which resamples it. */
export type RegionLayout =
  | 'same'
  | 'mirroredX'
  | 'mirroredY'
  | 'halfTurned'
  | 'quarterTurned'
  | 'quarterTurnedMirroredX'
  | 'quarterTurnedMirroredY'
  | 'threeQuarterTurned';

/** A change of the clipboard's layout (UI.md "Teren", „Zaznacz”): the two mirrors and the two turns. */
export type RegionTurn = 'mirrorX' | 'mirrorY' | 'halfTurn' | 'quarterTurn';

/** The map a region was copied on, named as the author reads its title. */
export interface RegionSource {
  readonly mapId: string;
  readonly title: string;
}

/** A copied region as it lies now, and how. */
export interface ClipboardEntry {
  readonly region: Region;
  readonly layout: RegionLayout;
  /** The region without the quarter turn, which every turn starts from: each layout is resampled from
   *  it once, never from a region turned before. */
  readonly exact: Region;
  readonly source: RegionSource;
}

/** The copied region the editor holds, which every map opened in the tab pastes. */
export interface RegionClipboard {
  held: ClipboardEntry | null;
}

export function createRegionClipboard(): RegionClipboard {
  return { held: null };
}

/** A layout as the mirrors its exact region holds and whether a quarter turn follows them. */
interface LayoutParts {
  readonly x: boolean;
  readonly y: boolean;
  readonly quarter: boolean;
}

const PARTS: Readonly<Record<RegionLayout, LayoutParts>> = {
  same: { x: false, y: false, quarter: false },
  mirroredX: { x: true, y: false, quarter: false },
  mirroredY: { x: false, y: true, quarter: false },
  halfTurned: { x: true, y: true, quarter: false },
  quarterTurned: { x: false, y: false, quarter: true },
  // A quarter turn after a mirror is the turn and then the other mirror.
  quarterTurnedMirroredY: { x: true, y: false, quarter: true },
  quarterTurnedMirroredX: { x: false, y: true, quarter: true },
  threeQuarterTurned: { x: true, y: true, quarter: true },
};

const LAYOUTS = Object.entries(PARTS) as readonly (readonly [RegionLayout, LayoutParts])[];

function layoutOf(parts: LayoutParts): RegionLayout {
  const found = LAYOUTS.find(
    ([, each]) => each.x === parts.x && each.y === parts.y && each.quarter === parts.quarter,
  );
  if (found === undefined) throw new Error('region: a layout has no name');
  return found[0];
}

/** Whether a region laid out so was turned a quarter, which resamples it and stretches its shape. */
export function isResampled(layout: RegionLayout): boolean {
  return PARTS[layout].quarter;
}

/** A region just copied on `source`, as it was copied. */
export function copiedEntry(region: Region, source: RegionSource): ClipboardEntry {
  return { region, layout: 'same', exact: region, source };
}

/**
 * `entry` turned by `turn`. A mirror or the half turn of the region turned a quarter is the turn of
 * its exact region mirrored the other way or turned by half, and a quarter turn of one turned a
 * quarter the half turn of its exact region, so every layout keeps its exact region and a mirror
 * twice gives back the layout before.
 */
export function turnedEntry(entry: ClipboardEntry, turn: RegionTurn): ClipboardEntry {
  const { x, y, quarter } = PARTS[entry.layout];
  const mirrored = (axis: 'horizontal' | 'vertical') => ({
    exact: mirroredRegion(entry.exact, axis),
    parts: axis === 'horizontal' ? { x: !x, y, quarter } : { x, y: !y, quarter },
  });
  const halfTurn = (stillQuarter: boolean) => ({
    exact: halfTurnedRegion(entry.exact),
    parts: { x: !x, y: !y, quarter: stillQuarter },
  });
  const next = (() => {
    switch (turn) {
      case 'mirrorX':
        return mirrored(quarter ? 'vertical' : 'horizontal');
      case 'mirrorY':
        return mirrored(quarter ? 'horizontal' : 'vertical');
      case 'halfTurn':
        return halfTurn(quarter);
      case 'quarterTurn':
        return quarter ? halfTurn(false) : { exact: entry.exact, parts: { x, y, quarter: true } };
    }
  })();
  return {
    region: next.parts.quarter ? quarterTurnedRegion(next.exact) : next.exact,
    layout: layoutOf(next.parts),
    exact: next.exact,
    source: entry.source,
  };
}
