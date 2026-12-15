import { MIN_START_GAP_HEXES } from '@open-northland/editor/players';
import { Container, Graphics, Text } from 'pixi.js';
import {
  drawLabelPlate,
  GOLD,
  INK,
  LABEL_BACK,
  LABEL_FONT,
  LABEL_PAD_X_PX,
  LABEL_PAD_Y_PX,
  LABEL_PX,
  LIGHT,
  PARCHMENT,
} from '../layers/map-label.js';
import { seatInk } from '../shell/seat-ink.js';
import { dashedOutline, hexagonCorners, type NodeWorld, type WorldBox } from './hexagon.js';

/** A start on the map, the Players stage's own mark: its node, its player's colour and
 *  number, its name; a closed player's is hollow. The selected one shows the ground it covers. */
export interface StartMark {
  readonly hx: number;
  readonly hy: number;
  readonly seat: number;
  readonly colour: number;
  readonly label: string;
  readonly closed: boolean;
  readonly selected: boolean;
  /** The hexes the start covers and the ring round it that should stay buildable. */
  readonly footprint: number;
  readonly ring: number;
}

/** The start a click would place: its ground in the player's colour and its
 *  name, or red with a cross and the reason where it may not stand, ringed red round the node in its
 *  way where one is. */
export interface StartGhost {
  /** The player whose start it is, whose own start keeps no gap from it. */
  readonly seat: number;
  readonly hx: number;
  readonly hy: number;
  readonly colour: number;
  readonly footprint: number;
  readonly ring: number;
  readonly label: string;
  readonly refused: boolean;
  readonly blocker: { readonly hx: number; readonly hy: number } | null;
}

/** The marks' look in screen px. Editor design values. */
const REFUSED = 0xff8f7a;
const REFUSED_FILL = 0xb3261e;
const REFUSED_TEXT = 0xffd2c8;
const CLOSED_FILL_ALPHA = 0.6;
const START_RADIUS_PX = 11;
/** A start's name is centred this far under its disc's centre, clear of the disc. */
const START_LABEL_GAP_PX = 2 * START_RADIUS_PX;
const OUTLINE_PX = 2;
const SELECTED_RING_PX = 1.5;
/** A closed start's dashed circle, drawn as a polygon of this many sides. */
const CLOSED_RING_SIDES = 16;
const SELECTED_OUTLINE_PX = 3;
const INK_PX = 2;
const RING_FILL_ALPHA = 0.08;
/** Light enough that the headquarters' ghost shows through it. */
const FOOTPRINT_FILL_ALPHA = 0.25;
const DASH_PX = 8;
const GAP_PX = 5;
const CLOSED_DASH_PX = 4;
const CLOSED_GAP_PX = 3;
const CROSS_ARM_PX = 9;
const CROSS_PX = 3;
/** The line of the gap round every other start while one is placed. */
const GAP_LINE_PX = 1.5;
/** The red rings round the node in a refused start's way. */
const BLOCKER_RADII_PX = [10, 16];
/** The ghost's label stands this far right of and below the pointer, and this far inside the view. */
const GHOST_LABEL_OFFSET_PX = 18;
const GHOST_LABEL_MARGIN_PX = 8;
/** A start's name shows from this zoom; the selected start's and the ghost's always. */
const LABEL_FROM_ZOOM = 0.6;
const HALF = 0.5;
/** A label's text is drawn white and coloured by its tint; the blocker's rings and the cross have a
 *  white halo under their colour. */
const TINTED_FILL = 0xffffff;
const HALO = 0xffffff;

export interface StartMarks {
  readonly container: Container;
  show(starts: readonly StartMark[]): void;
  ghost(ghost: StartGhost | null): void;
  /** Draw for the view's world box `view` and zoom `scale`. */
  frame(view: WorldBox, scale: number): void;
  setShown(shown: boolean): void;
  dispose(): void;
}

/**
 * The starts on the map and the ghost of the one being placed, over every sprite, their lines and names
 * the same size on screen at every zoom: each start a disc in its player's colour with the number, the
 * selected one ringed in gold with its ground; a closed player's hollow and dashed.
 */
/** `world` places the nodes; `covers` gives the world boxes of what lies over the view (the armed banner
 *  and the legend), which the ghost's label keeps clear of. */
export function createStartMarks(world: NodeWorld, covers: () => readonly WorldBox[]): StartMarks {
  const container = new Container();
  const shapes = new Graphics();
  const labels = new Container();
  container.addChild(shapes, labels);
  // Canvas text, not a bitmap font: the bitmap font every editor label shares lost the space after a
  // digit in these names. A start's labels are few.
  const pool: { readonly box: Container; readonly back: Graphics; readonly text: Text }[] = [];
  let used = 0;
  let starts: readonly StartMark[] = [];
  let shown: StartGhost | null = null;
  let scale = 1;
  let view: WorldBox | null = null;

  /** A label centred on `(x, y)`; its size on screen. */
  const label = (
    x: number,
    y: number,
    words: string,
    fill: number,
    back: boolean,
  ): { readonly width: number; readonly height: number; readonly box: Container } => {
    let made = pool[used];
    if (made === undefined) {
      const text = new Text({
        text: '',
        style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fontWeight: 'bold', fill: TINTED_FILL },
      });
      text.anchor.set(HALF);
      made = { box: new Container(), back: new Graphics(), text };
      made.box.addChild(made.back, made.text);
      labels.addChild(made.box);
      pool.push(made);
    }
    used += 1;
    made.box.visible = true;
    made.box.position.set(x, y);
    made.box.scale.set(1 / scale);
    made.text.text = words;
    made.text.tint = fill;
    made.back.clear();
    if (back) {
      const { width, height } = made.text;
      drawLabelPlate(
        made.back,
        { left: -width * HALF, top: -height * HALF, width, height },
        LABEL_BACK,
        null,
      );
    }
    return { width: made.text.width, height: made.text.height, box: made.box };
  };

  const outline = (points: readonly number[], colour: number, width: number, dash: boolean): void => {
    const line = (graphics: Graphics) =>
      dash ? dashedOutline(graphics, points, DASH_PX / scale, GAP_PX / scale) : graphics.poly([...points]);
    line(shapes).stroke({ color: INK, width: (width + INK_PX) / scale });
    line(shapes).stroke({ color: colour, width: width / scale });
  };

  const draw = (): void => {
    shapes.clear();
    for (const each of pool) each.box.visible = false;
    used = 0;
    for (const start of starts) {
      const at = world(start.hx, start.hy);
      if (start.selected && !start.closed) {
        outline(hexagonCorners(world, start.hx, start.hy, start.ring), GOLD, SELECTED_RING_PX, true);
        outline(hexagonCorners(world, start.hx, start.hy, start.footprint), GOLD, OUTLINE_PX, false);
      }
      const radius = START_RADIUS_PX / scale;
      if (start.closed) {
        shapes.circle(at.x, at.y, radius).fill({ color: LABEL_BACK, alpha: CLOSED_FILL_ALPHA });
        const ring = Array.from({ length: 2 * CLOSED_RING_SIDES }, (_, index) => {
          const angle = (Math.PI * 2 * Math.floor(index / 2)) / CLOSED_RING_SIDES;
          return index % 2 === 0 ? at.x + radius * Math.cos(angle) : at.y + radius * Math.sin(angle);
        });
        dashedOutline(shapes, ring, CLOSED_DASH_PX / scale, CLOSED_GAP_PX / scale).stroke({
          color: start.selected ? GOLD : PARCHMENT,
          width: OUTLINE_PX / scale,
        });
      } else {
        shapes
          .circle(at.x, at.y, radius)
          .fill(start.colour)
          .stroke({
            color: start.selected ? GOLD : INK,
            width: (start.selected ? SELECTED_OUTLINE_PX : OUTLINE_PX) / scale,
          });
      }
      label(at.x, at.y, String(start.seat), start.closed ? PARCHMENT : seatInk(start.colour), false);
      // The selected start's name stands under its ground, clear of the people round the headquarters.
      const under = start.selected
        ? Math.max(
            ...hexagonCorners(world, start.hx, start.hy, start.footprint).filter(
              (_, index) => index % 2 === 1,
            ),
          )
        : at.y;
      if (start.selected || scale >= LABEL_FROM_ZOOM)
        label(at.x, under + START_LABEL_GAP_PX / scale, start.label, LIGHT, true);
    }
    if (shown !== null) {
      // The gap every other start keeps, so the boundary is seen while the start is placed.
      for (const start of starts) {
        if (start.seat === shown.seat || start.closed) continue;
        const gap = hexagonCorners(world, start.hx, start.hy, MIN_START_GAP_HEXES);
        shapes.poly(gap).stroke({ color: INK, width: (GAP_LINE_PX + INK_PX) / scale });
        shapes.poly(gap).stroke({ color: REFUSED, width: GAP_LINE_PX / scale });
      }
      const { hx, hy, refused, colour } = shown;
      const ring = hexagonCorners(world, hx, hy, shown.ring);
      shapes.poly(ring).fill({ color: refused ? REFUSED : colour, alpha: RING_FILL_ALPHA });
      outline(ring, refused ? REFUSED : colour, OUTLINE_PX, true);
      const footprint = hexagonCorners(world, hx, hy, shown.footprint);
      shapes.poly(footprint).fill({ color: refused ? REFUSED_FILL : colour, alpha: FOOTPRINT_FILL_ALPHA });
      outline(footprint, refused ? REFUSED : GOLD, OUTLINE_PX, false);
      const at = world(hx, hy);
      if (refused) {
        const arm = CROSS_ARM_PX / scale;
        for (const [width, color] of [
          [CROSS_PX + INK_PX, INK],
          [CROSS_PX, HALO],
        ] as const) {
          shapes
            .moveTo(at.x - arm, at.y - arm)
            .lineTo(at.x + arm, at.y + arm)
            .moveTo(at.x + arm, at.y - arm)
            .lineTo(at.x - arm, at.y + arm)
            .stroke({ color, width: width / scale });
        }
      }
      if (shown.blocker !== null) {
        const node = world(shown.blocker.hx, shown.blocker.hy);
        for (const radius of BLOCKER_RADII_PX) {
          shapes
            .circle(node.x, node.y, radius / scale)
            .stroke({ color: HALO, width: (CROSS_PX + INK_PX) / scale });
          shapes
            .circle(node.x, node.y, radius / scale)
            .stroke({ color: REFUSED_FILL, width: CROSS_PX / scale });
        }
      }
      // Beside the pointer, wholly inside the view at every zoom, above the other marks.
      const made = label(at.x, at.y, shown.label, refused ? REFUSED_TEXT : LIGHT, true);
      const halfW = (made.width / 2 + LABEL_PAD_X_PX) / scale;
      const halfH = (made.height / 2 + LABEL_PAD_Y_PX) / scale;
      let x = at.x + GHOST_LABEL_OFFSET_PX / scale + halfW;
      let y = at.y + GHOST_LABEL_OFFSET_PX / scale + halfH;
      const margin = GHOST_LABEL_MARGIN_PX / scale;
      // Under what covers the view's top, the bar, the banner and the legend, then inside the view.
      for (const cover of covers()) {
        const meets =
          x + halfW > cover.minX &&
          x - halfW < cover.maxX &&
          y + halfH > cover.minY &&
          y - halfH < cover.maxY;
        if (meets) y = cover.maxY + halfH + margin;
      }
      if (view !== null) {
        x = Math.min(Math.max(x, view.minX + halfW + margin), view.maxX - halfW - margin);
        y = Math.min(Math.max(y, view.minY + halfH + margin), view.maxY - halfH - margin);
      }
      made.box.position.set(x, y);
      labels.setChildIndex(made.box, labels.children.length - 1);
    }
  };

  return {
    container,
    show(next) {
      starts = next;
      draw();
    },
    ghost(next) {
      shown = next;
      draw();
    },
    frame(box, next) {
      // Only the placed start's label reads the view, to stay inside it.
      const redraw = next !== scale || (box !== view && shown !== null);
      scale = next;
      view = box;
      if (redraw) draw();
    },
    setShown(next) {
      container.visible = next;
    },
    dispose() {
      container.destroy({ children: true });
    },
  };
}
