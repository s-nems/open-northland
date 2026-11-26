import { type ElevationField, halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { BitmapText, Container, TextStyle } from 'pixi.js';
import type { NodeRange } from './range.js';

/** The amounts of the things in a range of nodes: each deposit's and shoal's node and how much it holds. */
export type AmountSource = (
  range: NodeRange,
  visit: (hx: number, hy: number, amount: number) => void,
) => void;

/** A number's look in screen px at every zoom, beside its node. Editor design values. */
const NUMBER_PX = 13;
const NUMBER_FILL = 0xffe9a8;
const NUMBER_RIM = 0x0d100d;
const NUMBER_RIM_PX = 3;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
const BESIDE_X_PX = 9;
const BESIDE_Y_PX = -6;

/**
 * „Zasoby złóż” (UI.md "View layers"): the amount beside every deposit and shoal, a light number on a
 * dark rim at its screen size at every zoom. A draw reads only the nodes of its range, and keeps the
 * numbers it already shows.
 */
export interface AmountsLayer {
  readonly container: Container;
  draw(range: NodeRange): void;
  rescale(scale: number): void;
  dispose(): void;
}

export function createAmountsLayer(amounts: AmountSource, elevation: ElevationField): AmountsLayer {
  const container = new Container();
  // One style for every number, so they share one bitmap font.
  const style = new TextStyle({
    fontFamily: NUMBER_FONT,
    fontSize: NUMBER_PX,
    fontWeight: 'bold',
    fill: NUMBER_FILL,
    stroke: { color: NUMBER_RIM, width: NUMBER_RIM_PX },
  });
  const shown = new Map<string, BitmapText>();
  const spare: BitmapText[] = [];
  let scale = 1;
  const make = (): BitmapText => {
    const made = new BitmapText({ text: '', style });
    container.addChild(made);
    return made;
  };
  const place = (number: BitmapText, hx: number, hy: number): void => {
    number.scale.set(1 / scale);
    number.position.set(
      halfCellToScreenX(hx, hy) + BESIDE_X_PX / scale,
      halfCellToScreenY(hy) - elevation.liftAtNode(hx, hy) + BESIDE_Y_PX / scale,
    );
  };
  const where = new Map<BitmapText, readonly [number, number]>();
  return {
    container,
    draw(range) {
      const wanted = new Set<string>();
      amounts(range, (hx, hy, amount) => {
        const key = `${hx},${hy}`;
        wanted.add(key);
        const number = shown.get(key) ?? spare.pop() ?? make();
        shown.set(key, number);
        // A number already shown keeps its text: setting it lays its glyphs out again.
        if (number.text !== String(amount)) number.text = String(amount);
        number.visible = true;
        where.set(number, [hx, hy]);
        place(number, hx, hy);
      });
      for (const [key, number] of shown) {
        if (wanted.has(key)) continue;
        number.visible = false;
        spare.push(number);
        shown.delete(key);
      }
    },
    rescale(next) {
      scale = next;
      for (const number of shown.values()) {
        const at = where.get(number);
        if (at !== undefined) place(number, at[0], at[1]);
      }
    },
    dispose: () => container.destroy({ children: true }),
  };
}
