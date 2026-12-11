import type { MapNode } from '@open-northland/data';
import type { FishShoal } from '@open-northland/editor/model';
import { type ObjectSection, RESIDUAL_SECTION } from '@open-northland/editor/objects';
import {
  drawUnitSelectionRing,
  type ElevationField,
  halfCellToScreenX,
  halfCellToScreenY,
  type Viewport,
} from '@open-northland/render';
import { type BitmapText, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { AMOUNT_BESIDE_X_PX, AMOUNT_BESIDE_Y_PX, amountNumber } from '../../layers/amounts.js';
import { REFUSED_TINT } from '../../layers/lines.js';
import { UNTINTED } from '../../layers/map-label.js';
import { type NodeGrid, visibleNodes } from '../../layers/range.js';
import type { WorldBox } from '../../marks/hexagon.js';
import { FISH_TINT } from './amounts.js';
import { REFUSED_ALPHA, strokeCross } from './ghost.js';
import { NODE_RING, type RingOf } from './ring-sizes.js';
import { SECTION_COLOUR } from './select/colours.js';

/** The rings round the object „Znajdź na mapie” shows, white, and round each object „Zaznacz” selected,
 *  in its section's colour (`SECTION_COLOUR`): the game's selection ring at the thing's own size, its
 *  lines this many times as heavy. Editor design values. */
const FOUND_LIGHT = 0xffffff;
const RING_WEIGHT = 1.5;
/** The rectangle a drag selects with, in screen px: gold in a dark halo. Editor design values. */
const RECTANGLE_LIGHT = 0xf3c55a;
const FOUND_WIDTH_PX = 2.5;
const FOUND_INK = 0x14110c;
const FOUND_INK_WIDTH_PX = 5;
/** The most selected things in view drawn all with their rings; past it only the sections of
 *  {@link ALWAYS_RINGED} keep theirs and the rest show a diamond this many px across either way from its
 *  node in a dark rim, as rings overlapping in a dense forest read as noise. Past {@link MOST_RINGS} every
 *  one is a diamond, as tens of thousands of rings would take seconds to draw. Editor design values. */
const MOST_ALL_RINGED = 60;
const MOST_RINGS = 1000;
const ALWAYS_RINGED: ReadonlySet<ObjectSection> = new Set(['buildings', 'people', 'monsters', 'vehicles']);
const SELECTED_DOT_PX = { x: 6, y: 3.5 } as const;
const SELECTED_DOT_RIM_PX = 1.5;
const RECTANGLE_ALPHA = 0.12;
/** A shoal's mark while the shoal is chosen: its node's diamond, half a cell wide and tall, in the fish
 *  tint over a dark line. Editor design values. */
const SHOAL_HALF = { x: NODE_RING.rx, y: NODE_RING.ry } as const;
const SHOAL_FILL_ALPHA = 0.35;
const SHOAL_INK = 0x14110c;
const SHOAL_INK_WIDTH = 1.5;

/** The ghosts of what a stroke of „Rozsiej” has sown, as the game's ghosts look; a thing without its
 *  picture yet shows its node's diamond. Editor design values. */
const SOWN_ALPHA = 0.6;
const SOWN_MARK_ALPHA = 0.45;

/** The lines between a selected person and his home and workplace, or a selected building and its
 *  people: thin, light in a dark halo, with the row the author points at in the panel ringed. Editor
 *  design values. */
const LINK_LIGHT = 0xe8dcc0;
const LINK_WIDTH_PX = 1.5;
const LINK_INK_WIDTH_PX = 3.5;

/** What the link lines show: each line's two ends, and the unit the panel points at. A selection holds
 *  one person's links or one building's people, so they are few and drawn whole. */
export interface LinkMarks {
  readonly lines: readonly { readonly from: MapNode; readonly to: MapNode }[];
  readonly marked: MapNode | null;
}

/** A thing a stroke has sown so far or a run would lay: its node, and its picture with the frame's offset
 *  from the node, or null for one shown as its node's diamond in `tint`; a refused one red with a cross. */
export interface SownMark {
  readonly hx: number;
  readonly hy: number;
  readonly picture: {
    readonly texture: Texture;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly scale: number;
  } | null;
  readonly tint: number;
  readonly refused: boolean;
}

/**
 * What the Obiekty stage draws over every sprite besides the ghost: a red cross over each object a stroke
 * of „Gumka” has marked, the ring round the object „Znajdź na mapie” shows and those round what „Zaznacz”
 * selected with the rectangle it drags, while the shoal is chosen every shoal with its fish, which the
 * world draws only as swimming fish, and the ghosts of what a stroke of „Rozsiej” sows. A ring is the size
 * of the thing it goes round and zooms with it, its lines keep their screen width; the other marks keep
 * their screen size at every zoom. All are drawn only for the nodes the view shows.
 */
export interface ObjectMarks {
  readonly container: Container;
  /** Cross out the objects on `nodes`, indexes into the node lanes; none with null. */
  erasing(nodes: ReadonlySet<number> | null): void;
  /** Ring the object on node `at`; none with null. */
  found(at: MapNode | null): void;
  /** Ring what „Zaznacz” selected, by the section of what stands on each node, an index into the node
   *  lanes; none with null. */
  selected(nodes: ReadonlyMap<number, ObjectSection> | null): void;
  /** Outline the rectangle of the nodes of `box` a drag of „Zaznacz” covers; none with null. */
  rectangle(box: WorldBox | null): void;
  /** Mark `shoals`, each on its diamond with its fish, while the shoal is chosen; none with null. */
  shoals(list: readonly FishShoal[] | null): void;
  /** Show the ghosts of what a stroke of „Rozsiej” has sown so far, or of the posts a run of „Postaw”
   *  would lay; none with null. */
  sowing(things: readonly SownMark[] | null): void;
  /** Add the ghosts of what a stamp sowed, drawing those in view and leaving the others drawn. */
  sown(added: readonly SownMark[]): void;
  /** Draw the lines of a selected unit's links; none with null. */
  links(view: LinkMarks | null): void;
  /** The view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

/** `ringOf` sizes the ring round the thing on a node. */
export function createObjectMarks(elevation: ElevationField, nodes: NodeGrid, ringOf: RingOf): ObjectMarks {
  const container = new Container();
  const crosses = new Graphics();
  const ring = new Graphics();
  const selection = new Graphics();
  const dragged = new Graphics();
  const shoalMarks = new Graphics();
  const counts = new Container();
  const sown = new Container();
  sown.sortableChildren = true;
  const sownMarks = new Graphics();
  const linkLines = new Graphics();
  container.addChild(shoalMarks, counts, sown, sownMarks, linkLines, crosses, selection, dragged, ring);
  let linked: LinkMarks | null = null;
  /** The sprites of the ghosts drawn, and those kept for the next draw. */
  const spareSprites: Sprite[] = [];
  let sowing: SownMark[] | null = null;
  /** The counts drawn, and those kept for the next draw. */
  const spare: BitmapText[] = [];
  let shoalList: readonly FishShoal[] | null = null;
  let marked: ReadonlySet<number> | null = null;
  let ringed: MapNode | null = null;
  let chosen: ReadonlyMap<number, ObjectSection> | null = null;
  let box: WorldBox | null = null;
  let view: Viewport | null = null;
  let scale = 1;
  const xOf = (hx: number, hy: number): number => halfCellToScreenX(hx, hy);
  const yOf = (hx: number, hy: number): number => halfCellToScreenY(hy) - elevation.liftAtNode(hx, hy);

  /** Calls `visit` with each node of `marked` the view shows, by the fewer of the marks and the view's
   *  nodes. */
  const eachShown = (
    marked: ReadonlySet<number> | ReadonlyMap<number, unknown>,
    visit: (hx: number, hy: number) => void,
  ): void => {
    const range = view === null ? null : visibleNodes(view, elevation.maxLift, nodes);
    if (range === null) return;
    const shown = (range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1);
    if (marked.size <= shown) {
      for (const node of marked.keys()) {
        const hx = node % nodes.width;
        const hy = Math.floor(node / nodes.width);
        if (hx >= range.x0 && hx <= range.x1 && hy >= range.y0 && hy <= range.y1) visit(hx, hy);
      }
      return;
    }
    for (let hy = range.y0; hy <= range.y1; hy++)
      for (let hx = range.x0; hx <= range.x1; hx++) if (marked.has(hy * nodes.width + hx)) visit(hx, hy);
  };
  const drawCrosses = (): void => {
    crosses.clear();
    if (marked !== null) eachShown(marked, (hx, hy) => strokeCross(crosses, xOf(hx, hy), yOf(hx, hy), scale));
  };
  /** The shoals in view, each on its diamond with its fish beside it at its screen size. */
  const drawShoals = (): void => {
    shoalMarks.clear();
    for (const count of counts.removeChildren() as BitmapText[]) spare.push(count);
    const range = view === null || shoalList === null ? null : visibleNodes(view, elevation.maxLift, nodes);
    if (range === null || shoalList === null) return;
    for (const { hx, hy, count } of shoalList) {
      if (hx < range.x0 || hx > range.x1 || hy < range.y0 || hy > range.y1) continue;
      const x = xOf(hx, hy);
      const y = yOf(hx, hy);
      shoalMarks.poly([x, y - SHOAL_HALF.y, x + SHOAL_HALF.x, y, x, y + SHOAL_HALF.y, x - SHOAL_HALF.x, y]);
      const number = spare.pop() ?? amountNumber();
      number.text = String(count);
      number.tint = FISH_TINT;
      number.scale.set(1 / scale);
      number.position.set(x + AMOUNT_BESIDE_X_PX / scale, y + AMOUNT_BESIDE_Y_PX / scale);
      counts.addChild(number);
    }
    shoalMarks
      .fill({ color: FISH_TINT, alpha: SHOAL_FILL_ALPHA })
      .stroke({ color: SHOAL_INK, width: SHOAL_INK_WIDTH });
  };
  /** Draw the ghosts of `things` that the view shows, each sprite before the ones higher up the screen,
   *  and a cross over each refused one. */
  const drawGhosts = (things: readonly SownMark[]): void => {
    const range = view === null ? null : visibleNodes(view, elevation.maxLift, nodes);
    if (range === null) return;
    for (const { hx, hy, picture, tint, refused } of things) {
      if (hx < range.x0 || hx > range.x1 || hy < range.y0 || hy > range.y1) continue;
      const x = xOf(hx, hy);
      const y = yOf(hx, hy);
      if (picture === null) {
        sownMarks
          .poly([x, y - SHOAL_HALF.y, x + SHOAL_HALF.x, y, x, y + SHOAL_HALF.y, x - SHOAL_HALF.x, y])
          .fill({ color: refused ? REFUSED_TINT : tint, alpha: SOWN_MARK_ALPHA })
          .stroke({ color: SHOAL_INK, width: SHOAL_INK_WIDTH });
      } else {
        const ghost = spareSprites.pop() ?? new Sprite();
        ghost.texture = picture.texture;
        ghost.alpha = refused ? REFUSED_ALPHA : SOWN_ALPHA;
        ghost.tint = refused ? REFUSED_TINT : UNTINTED;
        ghost.scale.set(picture.scale);
        ghost.position.set(x + picture.offsetX, y + picture.offsetY);
        ghost.zIndex = y;
        sown.addChild(ghost);
      }
      if (refused) strokeCross(sownMarks, x, y, scale);
    }
  };
  /** The ghosts of every sown thing in view, drawn afresh. */
  const drawSown = (): void => {
    for (const ghost of sown.removeChildren() as Sprite[]) spareSprites.push(ghost);
    sownMarks.clear();
    if (sowing !== null) drawGhosts(sowing);
  };
  /** Ring the thing on node `(hx, hy)` on `graphics` in `light`, as the game rings a selected one. */
  const strokeRing = (graphics: Graphics, hx: number, hy: number, light: number): void => {
    const x = xOf(hx, hy);
    const y = yOf(hx, hy);
    const { cx, cy, rx, ry } = ringOf(hy * nodes.width + hx, x);
    drawUnitSelectionRing(graphics, { cx: x + cx, cy: y + cy, rx, ry }, scale, false, light, RING_WEIGHT);
  };
  const drawRing = (): void => {
    ring.clear();
    if (ringed !== null) strokeRing(ring, ringed.hx, ringed.hy, FOUND_LIGHT);
  };
  const drawSelection = (): void => {
    selection.clear();
    if (chosen === null) return;
    const sections = chosen;
    let shown = 0;
    eachShown(sections, () => shown++);
    const ringed = (section: ObjectSection): boolean =>
      shown <= MOST_ALL_RINGED || (shown <= MOST_RINGS && ALWAYS_RINGED.has(section));
    const dots = new Map<number, number[]>();
    const rim = (SELECTED_DOT_PX.x + SELECTED_DOT_RIM_PX) / SELECTED_DOT_PX.x;
    eachShown(sections, (hx, hy) => {
      const section = sections.get(hy * nodes.width + hx) ?? RESIDUAL_SECTION;
      const colour = SECTION_COLOUR[section];
      if (ringed(section)) {
        strokeRing(selection, hx, hy, colour);
        return;
      }
      const at = dots.get(colour) ?? [];
      at.push(xOf(hx, hy), yOf(hx, hy));
      dots.set(colour, at);
    });
    const dx = SELECTED_DOT_PX.x / scale;
    const dy = SELECTED_DOT_PX.y / scale;
    const diamonds = (at: readonly number[], grow: number): void => {
      for (let i = 0; i < at.length; i += 2) {
        const x = at[i] ?? 0;
        const y = at[i + 1] ?? 0;
        selection.poly([x, y - dy * grow, x + dx * grow, y, x, y + dy * grow, x - dx * grow, y]);
      }
    };
    for (const at of dots.values()) diamonds(at, rim);
    if (dots.size > 0) selection.fill({ color: FOUND_INK });
    for (const [colour, at] of dots) {
      diamonds(at, 1);
      selection.fill({ color: colour });
    }
  };
  const drawRectangle = (): void => {
    dragged.clear();
    if (box === null) return;
    const { minX, minY } = box;
    const width = box.maxX - minX;
    const height = box.maxY - minY;
    dragged
      .rect(minX, minY, width, height)
      .fill({ color: RECTANGLE_LIGHT, alpha: RECTANGLE_ALPHA })
      .stroke({ color: FOUND_INK, width: FOUND_INK_WIDTH_PX / scale })
      .rect(minX, minY, width, height)
      .stroke({ color: RECTANGLE_LIGHT, width: FOUND_WIDTH_PX / scale });
  };
  const drawLinks = (): void => {
    linkLines.clear();
    if (linked === null) return;
    for (const width of [LINK_INK_WIDTH_PX, LINK_WIDTH_PX]) {
      for (const { from, to } of linked.lines)
        linkLines
          .moveTo(xOf(from.hx, from.hy), yOf(from.hx, from.hy))
          .lineTo(xOf(to.hx, to.hy), yOf(to.hx, to.hy));
      linkLines.stroke({ color: width === LINK_WIDTH_PX ? LINK_LIGHT : FOUND_INK, width: width / scale });
    }
    if (linked.marked !== null) strokeRing(linkLines, linked.marked.hx, linked.marked.hy, FOUND_LIGHT);
  };
  return {
    container,
    links(next) {
      linked = next;
      drawLinks();
    },
    erasing(next) {
      marked = next;
      drawCrosses();
    },
    found(at) {
      ringed = at;
      drawRing();
    },
    selected(next) {
      chosen = next;
      drawSelection();
    },
    rectangle(next) {
      box = next;
      drawRectangle();
    },
    shoals(list) {
      shoalList = list;
      drawShoals();
    },
    sowing(things) {
      sowing = things === null ? null : [...things];
      drawSown();
    },
    sown(added) {
      sowing ??= [];
      sowing.push(...added);
      drawGhosts(added);
    },
    frame(next, nextScale) {
      view = next;
      const rescaled = nextScale !== scale;
      scale = nextScale;
      if (marked !== null) drawCrosses();
      if (chosen !== null) drawSelection();
      if (shoalList !== null) drawShoals();
      if (sowing !== null) drawSown();
      // A building's ring fits its picture as last drawn, which a move may first bring into view.
      if (ringed !== null) drawRing();
      if (linked !== null) drawLinks();
      if (rescaled) drawRectangle();
    },
    dispose() {
      for (const count of spare) count.destroy();
      for (const ghost of spareSprites) ghost.destroy();
      container.destroy({ children: true });
    },
  };
}
