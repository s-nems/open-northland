import { halfTurnedRegion, mirroredRegion, type Region } from '@open-northland/editor/model';

/** How the clipboard's region lies against the way it was copied. */
export type RegionLayout = 'same' | 'mirroredX' | 'mirroredY' | 'halfTurned';

/** A change of the clipboard's layout (UI.md "Teren", „Zaznacz”): the two mirrors and the half turn. */
export type RegionTurn = 'mirrorX' | 'mirrorY' | 'halfTurn';

/** A copied region as it lies now, and how. */
export interface ClipboardEntry {
  readonly region: Region;
  readonly layout: RegionLayout;
}

/** The copied region of the editor session, which a view built anew over the map keeps. */
export interface RegionClipboard {
  held: ClipboardEntry | null;
}

export function createRegionClipboard(): RegionClipboard {
  return { held: null };
}

/** Which mirrors a layout holds. */
const MIRRORS: Readonly<Record<RegionLayout, readonly [x: boolean, y: boolean]>> = {
  same: [false, false],
  mirroredX: [true, false],
  mirroredY: [false, true],
  halfTurned: [true, true],
};

function layoutOf(x: boolean, y: boolean): RegionLayout {
  if (x) return y ? 'halfTurned' : 'mirroredX';
  return y ? 'mirroredY' : 'same';
}

/** `entry` turned by `turn`: its region and its layout, a mirror twice back to the one before. */
export function turnedEntry(entry: ClipboardEntry, turn: RegionTurn): ClipboardEntry {
  const [x, y] = MIRRORS[entry.layout];
  switch (turn) {
    case 'mirrorX':
      return { region: mirroredRegion(entry.region, 'horizontal'), layout: layoutOf(!x, y) };
    case 'mirrorY':
      return { region: mirroredRegion(entry.region, 'vertical'), layout: layoutOf(x, !y) };
    case 'halfTurn':
      return { region: halfTurnedRegion(entry.region), layout: layoutOf(!x, !y) };
  }
}
