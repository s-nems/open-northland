import { type ElevationField, halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { BitmapText, Container, TextStyle } from 'pixi.js';
import type { NodeRange } from './range.js';

/** The amounts of the things in a range of nodes: each deposit's and shoal's node, how much it holds and
 *  the colour of its resource. */
export type AmountSource = (
  range: NodeRange,
  visit: (hx: number, hy: number, amount: number, tint: number) => void,
) => void;

/** A number's look in screen px at every zoom, beside its node: white tinted by its resource, on a dark
 *  rim. Editor design values. */
const NUMBER_PX = 13;
const NUMBER_FILL = 0xffffff;
const NUMBER_RIM = 0x0d100d;
const NUMBER_RIM_PX = 3;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
export const AMOUNT_BESIDE_X_PX = 9;
export const AMOUNT_BESIDE_Y_PX = -6;

/** One style for every amount drawn, so they share one bitmap font. */
let sharedStyle: TextStyle | null = null;

/** A number in the amounts' look, white for a tint. */
export function amountNumber(): BitmapText {
  sharedStyle ??= new TextStyle({
    fontFamily: NUMBER_FONT,
    fontSize: NUMBER_PX,
    fontWeight: 'bold',
    fill: NUMBER_FILL,
    stroke: { color: NUMBER_RIM, width: NUMBER_RIM_PX },
  });
  return new BitmapText({ text: '', style: sharedStyle });
}

/**
 * „Zasoby złóż” (UI.md "View layers"): the amount beside every deposit and shoal, tinted by its resource,
 * at its screen size. A draw reads only the nodes of its range and keeps the numbers it already shows;
 * a change redraws only its own nodes.
 */
export interface AmountsLayer {
  readonly container: Container;
  draw(range: NodeRange): void;
  /** The things of `box` changed: their numbers inside the drawn range are drawn again. */
  redraw(box: NodeRange): void;
  rescale(scale: number): void;
  dispose(): void;
}

export function createAmountsLayer(amounts: AmountSource, elevation: ElevationField): AmountsLayer {
  const container = new Container();
  /** Each number shown by its node, with the node. */
  const shown = new Map<string, { readonly number: BitmapText; readonly hx: number; readonly hy: number }>();
  const spare: BitmapText[] = [];
  let drawn: NodeRange | null = null;
  let scale = 1;
  const place = (number: BitmapText, hx: number, hy: number): void => {
    number.scale.set(1 / scale);
    number.position.set(
      halfCellToScreenX(hx, hy) + AMOUNT_BESIDE_X_PX / scale,
      halfCellToScreenY(hy) - elevation.liftAtNode(hx, hy) + AMOUNT_BESIDE_Y_PX / scale,
    );
  };
  const hide = (key: string): void => {
    const held = shown.get(key);
    if (held === undefined) return;
    held.number.visible = false;
    spare.push(held.number);
    shown.delete(key);
  };
  /** Draw the numbers of `range`, keeping the ones it shows already; `wanted` gathers its keys. */
  const fill = (range: NodeRange, wanted: Set<string>): void => {
    amounts(range, (hx, hy, amount, tint) => {
      const key = `${hx},${hy}`;
      wanted.add(key);
      let held = shown.get(key);
      if (held === undefined) {
        const number = spare.pop() ?? container.addChild(amountNumber());
        held = { number, hx, hy };
        shown.set(key, held);
      }
      const { number } = held;
      // A number already shown keeps its text: setting it lays its glyphs out again.
      if (number.text !== String(amount)) number.text = String(amount);
      number.tint = tint;
      number.visible = true;
      place(number, hx, hy);
    });
  };
  const inside = (range: NodeRange, hx: number, hy: number): boolean =>
    hx >= range.x0 && hx <= range.x1 && hy >= range.y0 && hy <= range.y1;
  return {
    container,
    draw(range) {
      drawn = range;
      const wanted = new Set<string>();
      fill(range, wanted);
      for (const key of [...shown.keys()]) if (!wanted.has(key)) hide(key);
    },
    redraw(box) {
      if (drawn === null) return;
      const range = {
        x0: Math.max(box.x0, drawn.x0),
        x1: Math.min(box.x1, drawn.x1),
        y0: Math.max(box.y0, drawn.y0),
        y1: Math.min(box.y1, drawn.y1),
      };
      if (range.x0 > range.x1 || range.y0 > range.y1) return;
      const wanted = new Set<string>();
      fill(range, wanted);
      for (const [key, { hx, hy }] of [...shown]) if (inside(range, hx, hy) && !wanted.has(key)) hide(key);
    },
    rescale(next) {
      scale = next;
      for (const { number, hx, hy } of shown.values()) place(number, hx, hy);
    },
    dispose: () => container.destroy({ children: true }),
  };
}
