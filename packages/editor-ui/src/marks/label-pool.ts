import { Container, Graphics, Text } from 'pixi.js';
import { drawLabelPlate, LABEL_FONT, LABEL_PX } from '../layers/map-label.js';

const HALF = 0.5;
/** A label's text is drawn white and coloured by its tint. */
const TINTED_FILL = 0xffffff;

/** The plate behind a label's words: its fill, and the colour of its edge or none. */
export interface LabelPlate {
  readonly fill: number;
  readonly edge: number | null;
}

/** A label drawn: its container, and the size of its words on screen. */
export interface PlacedLabel {
  readonly box: Container;
  readonly width: number;
  readonly height: number;
}

export interface LabelPool {
  readonly container: Container;
  /** Hide every label, before a new draw places its own. */
  clear(): void;
  /** Words centred on `(x, y)` in world px, the same size on screen at every zoom `scale`. */
  place(
    x: number,
    y: number,
    words: string,
    scale: number,
    fill: number,
    plate: LabelPlate | null,
  ): PlacedLabel;
}

/** The labels of a set of marks, their nodes kept from draw to draw. Canvas text, not the bitmap font
 *  every editor label shares, which lost the space after a digit in a start's name; such labels are few. */
export function createLabelPool(): LabelPool {
  const container = new Container();
  const pool: { readonly box: Container; readonly back: Graphics; readonly text: Text }[] = [];
  let used = 0;
  const next = () => {
    const kept = pool[used];
    used += 1;
    if (kept !== undefined) return kept;
    const text = new Text({
      text: '',
      style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fontWeight: 'bold', fill: TINTED_FILL },
    });
    text.anchor.set(HALF);
    const made = { box: new Container(), back: new Graphics(), text };
    made.box.addChild(made.back, made.text);
    container.addChild(made.box);
    pool.push(made);
    return made;
  };
  return {
    container,
    clear() {
      for (const each of pool) each.box.visible = false;
      used = 0;
    },
    place(x, y, words, scale, fill, plate) {
      const { box, back, text } = next();
      box.visible = true;
      box.position.set(x, y);
      box.scale.set(1 / scale);
      text.text = words;
      text.tint = fill;
      const { width, height } = text;
      back.clear();
      if (plate !== null)
        drawLabelPlate(
          back,
          { left: -width * HALF, top: -height * HALF, width, height },
          plate.fill,
          plate.edge,
        );
      return { box, width, height };
    },
  };
}
