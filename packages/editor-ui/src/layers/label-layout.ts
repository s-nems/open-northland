import { formatMessage } from '@open-northland/i18n';
import { LABEL_PAD_X_PX, LABEL_PAD_Y_PX } from './map-label.js';

/** The kinds of thing „Podpisy” writes at, from the one it keeps longest in a crowd. */
export const LABEL_KINDS = ['building', 'chest', 'vehicle', 'goods', 'animal', 'person', 'signpost'] as const;
export type LabelKind = (typeof LABEL_KINDS)[number];

/** What „Podpisy” writes at a thing of the world. */
export interface ThingLabel {
  readonly kind: LabelKind;
  /** The game's name of it: a building with its level, a chest with what it hands out. */
  readonly name: string;
  /** How many it stands for: the units of a pile of one good, else one. */
  readonly count: number;
  /** Its owner's script number; null for a thing without one. */
  readonly owner: number | null;
}

/** A thing to label: its label and its feet in world px. */
export interface LabelledThing {
  readonly label: ThingLabel;
  readonly x: number;
  readonly y: number;
}

/** A label placed: what it says, the feet it hangs under in world px, and its words' size in screen px. */
export interface PlacedLabel {
  readonly label: ThingLabel;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type TextSize = (text: string) => { readonly width: number; readonly height: number };

/** Labels alike closer than this, in screen px, merge into one with their count. An editor design
 *  value: about a settler's width at 100 %. */
export const MERGE_PX = 40;
/** Screen px between a thing's feet and the top of its label's words, which hang under it. */
export const DROP_PX = 4;
/** The side of a cell of the grid the placed labels are looked up by, in screen px. */
const GRID_PX = 128;
/** A label's words hang centred under its thing. */
export const CENTRED = 0.5;
const RANK: ReadonlyMap<LabelKind, number> = new Map(LABEL_KINDS.map((kind, rank) => [kind, rank]));
const rankOf = (kind: LabelKind): number => RANK.get(kind) ?? LABEL_KINDS.length;

/** A box in screen px. */
interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The boxes held in each cell of a grid `cellPx` wide. */
class BoxGrid<T extends Box> {
  private readonly cells = new Map<string, T[]>();
  constructor(private readonly cellPx: number) {}

  /** Every cell `box` reaches. */
  private *cellsOf(box: Box): Generator<string> {
    for (let gy = Math.floor(box.y0 / this.cellPx); gy <= Math.floor(box.y1 / this.cellPx); gy++)
      for (let gx = Math.floor(box.x0 / this.cellPx); gx <= Math.floor(box.x1 / this.cellPx); gx++)
        yield `${gx},${gy}`;
  }

  add(box: T): void {
    for (const cell of this.cellsOf(box)) {
      const held = this.cells.get(cell);
      if (held === undefined) this.cells.set(cell, [box]);
      else held.push(box);
    }
  }

  /** A box held in a cell `box` reaches for which `test` holds. */
  find(box: Box, test: (held: T) => boolean): T | undefined {
    for (const cell of this.cellsOf(box)) {
      const found = this.cells.get(cell)?.find(test);
      if (found !== undefined) return found;
    }
    return undefined;
  }
}

const overlap = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/** A thing's label with the things alike merged into it so far. */
interface Merged {
  readonly key: string;
  readonly thing: LabelledThing;
  count: number;
}

/**
 * The labels of `things` at zoom `scale`, each hanging centred under its thing at its screen size: things
 * of one label, kind and owner within {@link MERGE_PX} of each other on the screen share one, which
 * `counted` writes with their count, and a label that would cover one placed before it is left out. A
 * crowd keeps its buildings first and its people and signposts last, then reads top to bottom, so the
 * same things give the same labels on every draw.
 */
export function layoutLabels(
  things: readonly LabelledThing[],
  scale: number,
  sizeOf: TextSize,
  counted: string,
): PlacedLabel[] {
  const order = [...things].sort(
    (a, b) => rankOf(a.label.kind) - rankOf(b.label.kind) || a.y - b.y || a.x - b.x,
  );
  const merged: Merged[] = [];
  const near = new BoxGrid<Box & { readonly into: Merged }>(MERGE_PX);
  for (const thing of order) {
    const { label } = thing;
    const key = `${label.kind}|${label.owner ?? ''}|${label.name}`;
    const x = thing.x * scale;
    const y = thing.y * scale;
    const reach = { x0: x - MERGE_PX, x1: x + MERGE_PX, y0: y - MERGE_PX, y1: y + MERGE_PX };
    const alike = near.find(
      reach,
      ({ into }) =>
        into.key === key && Math.hypot(into.thing.x * scale - x, into.thing.y * scale - y) <= MERGE_PX,
    )?.into;
    if (alike !== undefined) {
      alike.count += label.count;
      continue;
    }
    const into = { key, thing, count: label.count };
    merged.push(into);
    near.add({ x0: x, x1: x, y0: y, y1: y, into });
  }
  const placed: PlacedLabel[] = [];
  const taken = new BoxGrid<Box>(GRID_PX);
  for (const { thing, count } of merged) {
    const { label } = thing;
    const text = count > 1 ? formatMessage(counted, { count, name: label.name }) : label.name;
    const { width, height } = sizeOf(text);
    const x = thing.x * scale;
    const y = thing.y * scale + DROP_PX;
    const box = {
      x0: x - width * CENTRED - LABEL_PAD_X_PX,
      x1: x + width * CENTRED + LABEL_PAD_X_PX,
      y0: y - LABEL_PAD_Y_PX,
      y1: y + height + LABEL_PAD_Y_PX,
    };
    if (taken.find(box, (held) => overlap(box, held)) !== undefined) continue;
    taken.add(box);
    placed.push({ label, text, x: thing.x, y: thing.y, width, height });
  }
  return placed;
}
