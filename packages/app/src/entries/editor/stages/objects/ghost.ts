import {
  drawableFrame,
  type ElevationField,
  halfCellToScreen,
  type MapObjectSprite,
  type Viewport,
} from '@open-northland/render';
import { BitmapText, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { AMOUNT_BESIDE_X_PX, AMOUNT_BESIDE_Y_PX, amountNumber } from '../../layers/amounts.js';
import { REFUSED_TINT } from '../../layers/lines.js';

/** Where the ghost stands and what it says: the sprite the map's loader gives the chosen kind (null for a
 *  kind that draws no sprite), its node, the other nodes a herd takes, the ring of its owner's colour, the
 *  amount a deposit, a shoal or a herd will hold with its tint, why a click there places nothing (null
 *  where it places), and else a word under it, as what a stroke there sows (null for none), which warns
 *  where a click takes off a building or people. */
export interface GhostView {
  readonly sprite: MapObjectSprite | null;
  readonly hx: number;
  readonly hy: number;
  readonly others: readonly { readonly hx: number; readonly hy: number }[];
  readonly ring: number | null;
  readonly amount: { readonly text: string; readonly tint: number } | null;
  readonly refusal: string | null;
  readonly note: string | null;
  readonly warns?: boolean;
}

/** The look of the ghost, after the game's own placement ghost, translucent and red where refused; white
 *  leaves a sprite its own colours. Editor design values. */
const GHOST_ALPHA = 0.6;
export const REFUSED_ALPHA = 0.45;
export const UNTINTED = 0xffffff;
const RING_RADIUS = { x: 15, y: 7.5 } as const;
const RING_WIDTH = 2.5;
const RING_INK = 0x14110c;
const RING_INK_WIDTH = 4.5;
/** The cross and the reason of a refusal, in screen px. */
const CROSS_HALF_PX = 7;
const CROSS_WIDTH_PX = 2.5;
const CROSS_INK_WIDTH_PX = 5;
const REFUSE_RED = 0xc4161c;
const NOTE_EDGE = 0xb58a3f;
const LIGHT = 0xfff6de;
/** A note that warns: amber words on an amber edge. */
const WARN_EDGE = 0xe8892a;
const WARN_INK = 0xffc978;
const LABEL_FONT = 'Alegreya Sans, sans-serif';
const LABEL_PX = 13;
const LABEL_BACK = 0x0f1512;
const LABEL_BACK_ALPHA = 0.9;
const LABEL_PAD_X_PX = 6;
const LABEL_PAD_Y_PX = 3;
const LABEL_GAP_PX = 14;
const LABEL_EDGE_PX = 1;
const HALF = 0.5;
/** Every ghost stands on its node's diamond, half a cell wide and half a cell tall, so a small or dull
 *  kind shows where it lands. */
const MARKER_HALF = { x: 17, y: 9.5 } as const;
const MARKER_OUTLINE = 1.5;
const MARKER_FILL_ALPHA = 0.28;

/**
 * The chosen kind under the pointer, over every sprite: its own picture translucent on the node it would
 * take, red with a cross and the reason under it where a click places nothing. The cross and the reason
 * keep their screen size at every zoom.
 */
export interface ObjectGhost {
  readonly container: Container;
  show(view: GhostView | null): void;
  /** The view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. The
   *  reason under a refused ghost stays inside it. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

export function createObjectGhost(elevation: ElevationField): ObjectGhost {
  const container = new Container();
  container.visible = false;
  const ring = new Graphics();
  const body = new Sprite();
  const marker = new Graphics();
  marker
    .poly([0, -MARKER_HALF.y, MARKER_HALF.x, 0, 0, MARKER_HALF.y, -MARKER_HALF.x, 0])
    .fill({ color: LIGHT, alpha: MARKER_FILL_ALPHA })
    .stroke({ color: RING_INK, width: MARKER_OUTLINE });
  const digit = amountNumber();
  /** A herd's other nodes, each on its diamond as the ghost's own. */
  const others = new Graphics();
  const badge = new Container();
  const cross = new Graphics();
  const back = new Graphics();
  const label = new BitmapText({
    text: '',
    style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fill: LIGHT },
  });
  label.anchor.set(HALF, 0);
  badge.addChild(cross, back, label);
  container.addChild(others, marker, ring, body, digit, badge);
  /** The sprite the body's texture was drawn from, and what the badge says. */
  let drawnFrom: MapObjectSprite | null = null;
  let said: string | null = null;
  /** The owner colour the ring was drawn in, null for none, and the other nodes drawn, by node. */
  let ringed: number | null = null;
  let othersDrawn = '';
  let scale = 1;
  let view: Viewport | null = null;

  const drawBody = (sprite: MapObjectSprite | null): void => {
    if (sprite === drawnFrom) return;
    drawnFrom = sprite;
    const old = body.texture;
    body.texture = textureOf(sprite) ?? Texture.EMPTY;
    if (old !== Texture.EMPTY) old.destroy(true);
    // The body stands on the node's feet anchor as the map's layer draws the placed object: its frame's
    // offset at the sprite's scale.
    const frame = sprite?.frames[0];
    const scale = sprite?.scale ?? 1;
    body.scale.set(scale);
    body.position.set((frame?.offsetX ?? 0) * scale, (frame?.offsetY ?? 0) * scale);
  };
  /** The word under the ghost: a refusal with its cross on a red edge, a note on a bronze one, a warning
   *  in amber. */
  const drawBadge = (text: string | null, refused: boolean, warns: boolean): void => {
    badge.visible = text !== null;
    const key = text === null ? null : `${refused}:${warns}:${text}`;
    if (text === null || key === said) return;
    said = key;
    cross.clear();
    if (refused) strokeCross(cross, 0, 0, 1);
    label.text = text;
    label.tint = warns && !refused ? WARN_INK : UNTINTED;
    label.position.set(0, LABEL_GAP_PX);
    back.clear();
    back
      .rect(
        -label.width * HALF - LABEL_PAD_X_PX,
        LABEL_GAP_PX - LABEL_PAD_Y_PX,
        label.width + 2 * LABEL_PAD_X_PX,
        label.height + 2 * LABEL_PAD_Y_PX,
      )
      .fill({ color: LABEL_BACK, alpha: LABEL_BACK_ALPHA })
      .stroke({ color: refused ? REFUSE_RED : warns ? WARN_EDGE : NOTE_EDGE, width: LABEL_EDGE_PX });
  };

  /** The owner's ring, drawn again only when the owner changes, not on every move of the pointer. */
  const drawRing = (colour: number | null): void => {
    if (colour === ringed) return;
    ringed = colour;
    ring.clear();
    if (colour === null) return;
    ring
      .ellipse(0, 0, RING_RADIUS.x, RING_RADIUS.y)
      .stroke({ color: RING_INK, width: RING_INK_WIDTH })
      .ellipse(0, 0, RING_RADIUS.x, RING_RADIUS.y)
      .stroke({ color: colour, width: RING_WIDTH });
  };

  /** A herd's other nodes about the ghost's own at `(x, y)`, drawn again only when they change. */
  const drawOthers = (view: GhostView, x: number, y: number): void => {
    const key = view.others.map(({ hx, hy }) => `${hx},${hy}`).join(';');
    if (key === othersDrawn) return;
    othersDrawn = key;
    others.clear();
    for (const { hx, hy } of view.others) {
      const at = halfCellToScreen(hx, hy);
      const dx = at.x - x;
      const dy = at.y - elevation.liftAtNode(hx, hy) - y;
      others.poly([
        dx,
        dy - MARKER_HALF.y,
        dx + MARKER_HALF.x,
        dy,
        dx,
        dy + MARKER_HALF.y,
        dx - MARKER_HALF.x,
        dy,
      ]);
    }
    if (view.others.length > 0)
      others
        .fill({ color: LIGHT, alpha: MARKER_FILL_ALPHA })
        .stroke({ color: RING_INK, width: MARKER_OUTLINE });
  };
  /** The badge and the digit keep their screen size, and the reason stays inside the view. */
  const fit = (): void => {
    badge.scale.set(1 / scale);
    digit.scale.set(1 / scale);
    digit.position.set(AMOUNT_BESIDE_X_PX / scale, AMOUNT_BESIDE_Y_PX / scale);
    const reach = (label.width * HALF + LABEL_PAD_X_PX) / scale;
    const x = container.position.x;
    badge.x =
      view === null || !badge.visible
        ? 0
        : Math.min(Math.max(0, view.minX + reach - x), view.maxX - reach - x);
  };
  return {
    container,
    show(view) {
      container.visible = view !== null;
      if (view === null) return;
      drawBody(view.sprite);
      const refused = view.refusal !== null;
      body.alpha = refused ? REFUSED_ALPHA : GHOST_ALPHA;
      body.tint = refused ? REFUSED_TINT : UNTINTED;
      drawRing(view.ring);
      drawBadge(view.refusal ?? view.note, view.refusal !== null, view.warns === true);
      digit.visible = view.amount !== null;
      if (view.amount !== null) {
        if (digit.text !== view.amount.text) digit.text = view.amount.text;
        digit.tint = view.amount.tint;
      }
      const at = halfCellToScreen(view.hx, view.hy);
      const y = at.y - elevation.liftAtNode(view.hx, view.hy);
      container.position.set(at.x, y);
      drawOthers(view, at.x, y);
      fit();
    },
    frame(next, nextScale) {
      view = next;
      scale = nextScale;
      fit();
    },
    dispose() {
      if (body.texture !== Texture.EMPTY) body.texture.destroy(true);
      container.destroy({ children: true });
    },
  };
}

/** The cross of a refusal, light in red ink, about `(x, y)` at `1 / scale` of its screen size. */
export function strokeCross(graphics: Graphics, x: number, y: number, scale: number): void {
  const half = CROSS_HALF_PX / scale;
  for (const width of [CROSS_INK_WIDTH_PX, CROSS_WIDTH_PX]) {
    graphics
      .moveTo(x - half, y - half)
      .lineTo(x + half, y + half)
      .moveTo(x - half, y + half)
      .lineTo(x + half, y - half)
      .stroke({ color: width === CROSS_INK_WIDTH_PX ? REFUSE_RED : LIGHT, width: width / scale });
  }
}

/** The first frame of `sprite` on a canvas of its own, as a texture; null for none or a page the
 *  browser cannot draw from. */
export function textureOf(sprite: MapObjectSprite | null): Texture | null {
  const frame = sprite?.frames[0];
  if (sprite === null || frame === undefined) return null;
  const drawable = drawableFrame(sprite.source, frame);
  if (drawable === null) return null;
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(
    drawable.image,
    drawable.x,
    drawable.y,
    frame.width,
    frame.height,
    0,
    0,
    frame.width,
    frame.height,
  );
  return Texture.from(canvas);
}
