import type { MapNode } from '@open-northland/data';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render/data';
import { CELL_PX } from './nodes.js';
import { herdSowing, SCATTER_PRESETS } from './presets.js';

/** Screen points at least `spacing` px apart, each found by the square `spacing` px wide it lies in, so a
 *  test costs the nine squares round it whatever the stroke holds. */
export function apartPoints(spacing: number) {
  const squares = new Map<string, { readonly x: number; readonly y: number }[]>();
  const keyOf = (x: number, y: number): string => `${Math.floor(x / spacing)},${Math.floor(y / spacing)}`;
  return {
    near(x: number, y: number): boolean {
      for (let dy = -spacing; dy <= spacing; dy += spacing)
        for (let dx = -spacing; dx <= spacing; dx += spacing)
          if (squares.get(keyOf(x + dx, y + dy))?.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < spacing ** 2))
            return true;
      return false;
    },
    add(x: number, y: number): void {
      const key = keyOf(x, y);
      const held = squares.get(key);
      if (held === undefined) squares.set(key, [{ x, y }]);
      else held.push({ x, y });
    },
  };
}

/** Nodes a held press keeps `cells` cells apart on screen: whether a node stands clear of every one
 *  added, and adding one. */
export interface ApartNodes {
  clear(at: MapNode): boolean;
  add(at: MapNode): void;
}

export function apartNodes(cells: number): ApartNodes {
  const kept = apartPoints(cells * CELL_PX);
  return {
    clear: ({ hx, hy }) => !kept.near(halfCellToScreenX(hx, hy), halfCellToScreenY(hy)),
    add: ({ hx, hy }) => kept.add(halfCellToScreenX(hx, hy), halfCellToScreenY(hy)),
  };
}

/** The cells between two landscape objects or units a held press of „Postaw” places, so none stands on the
 *  node beside the one before. An editor design value. */
const HELD_SPACING_CELLS = 1;

/** The cells a held press of „Postaw” keeps between the copies of `thing` it places: a herd or a shoal as
 *  far apart as their brush keeps them at the usual density, anything else {@link HELD_SPACING_CELLS}. */
export function heldSpacingCells(
  thing:
    | { readonly thing: 'herd'; readonly species: string }
    | { readonly thing: 'shoal' | 'landscape' | 'owned' },
): number {
  if (thing.thing === 'herd') return herdSowing(thing.species, 1).spacing;
  if (thing.thing !== 'shoal') return HELD_SPACING_CELLS;
  const shoals = SCATTER_PRESETS.find((preset) => preset.sows === 'shoals');
  return shoals?.sows === 'shoals' ? shoals.spacing : HELD_SPACING_CELLS;
}
