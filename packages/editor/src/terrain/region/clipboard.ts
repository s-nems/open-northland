import {
  halfTurnedRegion,
  type LinePieces,
  linePieces,
  mirroredRegion,
  quarterTurnedRegion,
  type Region,
} from '../../model/index.js';

/** How the clipboard's region lies against the way it was copied: mirrored or turned by half, or
 *  turned a quarter clockwise, which resamples it, and mirrored or turned by half after that turn. */
export type RegionLayout =
  | 'same'
  | 'mirroredX'
  | 'mirroredY'
  | 'halfTurned'
  | 'quarterTurned'
  | 'quarterTurnedMirroredX'
  | 'quarterTurnedMirroredY'
  | 'threeQuarterTurned';

/** A change of the clipboard's layout: the two mirrors and the two turns. */
export type RegionTurn = 'mirrorX' | 'mirrorY' | 'halfTurn' | 'quarterTurn';

/** The map a region was copied on, named as the author reads its title; for a saved fragment, the map
 *  that carries it and the fragment's name. */
export interface RegionSource {
  readonly mapId: string;
  readonly title: string;
  readonly fragment?: true;
}

/** The copied region turned a quarter, resampled once, and the pieces its roads and walls make before
 *  and after the turn, which breaks a line along a slant. The region goes once the tool is left, where
 *  the clipboard does not lie as it, and a later turn resamples it again. */
export interface QuarterTurn {
  readonly region: Region | null;
  readonly before: LinePieces;
  readonly after: LinePieces;
}

/** A copied region as it lies now, and how. */
export interface ClipboardEntry {
  readonly region: Region;
  readonly layout: RegionLayout;
  /** The region as it was copied, which every quarter turn starts from. */
  readonly copied: Region;
  /** The copied region turned a quarter, kept once made: a mirror after it is exact, and no layout
   *  resamples twice. */
  readonly quarter: QuarterTurn | null;
  readonly source: RegionSource;
}

/** The copied region the editor holds, which every map opened in the tab pastes. */
export interface RegionClipboard {
  held: ClipboardEntry | null;
}

export function createRegionClipboard(): RegionClipboard {
  return { held: null };
}

/** A layout as whether a quarter turn comes first and the mirrors that follow it. */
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
  quarterTurnedMirroredX: { x: true, y: false, quarter: true },
  quarterTurnedMirroredY: { x: false, y: true, quarter: true },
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
  return { region, layout: 'same', copied: region, quarter: null, source };
}

/** `region` mirrored as `x` and `y` say: both mirrors are the half turn. */
function laidOut(region: Region, x: boolean, y: boolean): Region {
  if (x && y) return halfTurnedRegion(region);
  if (x) return mirroredRegion(region, 'horizontal');
  return y ? mirroredRegion(region, 'vertical') : region;
}

/**
 * `entry` turned by `turn`. A mirror and the half turn act on the region as it lies, exactly. A quarter
 * turn of a region not turned is the copied region turned and then mirrored the other way, and of one
 * turned a quarter the copied region turned by half and mirrored the other way, so a quarter turn
 * resamples only the copied region and a mirror twice gives back the layout before.
 */
export function turnedEntry(entry: ClipboardEntry, turn: RegionTurn): ClipboardEntry {
  const { x, y, quarter } = PARTS[entry.layout];
  const next = (region: Region, parts: LayoutParts, kept = entry.quarter): ClipboardEntry => ({
    ...entry,
    region,
    layout: layoutOf(parts),
    quarter: kept,
  });
  switch (turn) {
    case 'mirrorX':
      return next(mirroredRegion(entry.region, 'horizontal'), { x: !x, y, quarter });
    case 'mirrorY':
      return next(mirroredRegion(entry.region, 'vertical'), { x, y: !y, quarter });
    case 'halfTurn':
      return next(halfTurnedRegion(entry.region), { x: !x, y: !y, quarter });
    case 'quarterTurn': {
      if (quarter) return next(laidOut(entry.copied, !y, !x), { x: !y, y: !x, quarter: false });
      const kept = entry.quarter?.region ?? null;
      const turned =
        kept !== null && entry.quarter !== null
          ? { ...entry.quarter, region: kept }
          : quarterTurnOf(entry.copied);
      return next(laidOut(turned.region, y, x), { x: y, y: x, quarter: true }, turned);
    }
  }
}

/** `entry` without the turned region it keeps for a later turn, unless it lies as that region now: a
 *  copy of a whole 1000 x 1000 map holds tens of MB a region. */
export function withoutKeptTurn(entry: ClipboardEntry): ClipboardEntry {
  const { quarter } = entry;
  if (quarter === null || quarter.region === null || quarter.region === entry.region) return entry;
  return { ...entry, quarter: { ...quarter, region: null } };
}

function quarterTurnOf(copied: Region): QuarterTurn & { readonly region: Region } {
  const region = quarterTurnedRegion(copied);
  return { region, before: linePieces(copied), after: linePieces(region) };
}
