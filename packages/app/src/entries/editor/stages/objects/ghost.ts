import {
  drawableFrame,
  type ElevationField,
  halfCellToScreen,
  type MapObjectSprite,
} from '@open-northland/render';
import { BitmapText, Container, Graphics, Sprite, Texture } from 'pixi.js';

/** Where the ghost stands and what it says: the sprite the map's loader gives the chosen kind (null for a
 *  kind that draws no sprite), its node, the ring of its owner's colour, and why a click there places
 *  nothing (null where it places). */
export interface GhostView {
  readonly sprite: MapObjectSprite | null;
  readonly hx: number;
  readonly hy: number;
  readonly ring: number | null;
  readonly refusal: string | null;
}

/** The look of the ghost, after the game's own placement ghost. Editor design values. */
const GHOST_ALPHA = 0.6;
const REFUSED_ALPHA = 0.45;
const REFUSED_TINT = 0xff6a5a;
const UNTINTED = 0xffffff;
const RING_RADIUS = { x: 15, y: 7.5 } as const;
const RING_WIDTH = 2.5;
const RING_INK = 0x14110c;
const RING_INK_WIDTH = 4.5;
/** The cross and the reason of a refusal, in screen px. */
const CROSS_HALF_PX = 7;
const CROSS_WIDTH_PX = 2.5;
const CROSS_INK_WIDTH_PX = 5;
const REFUSE_RED = 0xc4161c;
const LIGHT = 0xfff6de;
const LABEL_FONT = 'Alegreya Sans, sans-serif';
const LABEL_PX = 13;
const LABEL_BACK = 0x0f1512;
const LABEL_BACK_ALPHA = 0.9;
const LABEL_PAD_X_PX = 6;
const LABEL_PAD_Y_PX = 3;
const LABEL_GAP_PX = 14;
const LABEL_EDGE_PX = 1;
const HALF = 0.5;
/** A kind that draws no sprite shows as a diamond on its node, half a cell wide. */
const MARKER_HALF = { x: 17, y: 9.5 } as const;
const MARKER_OUTLINE = 1.5;

/**
 * The chosen kind under the pointer, over every sprite: its own picture translucent on the node it would
 * take, red with a cross and the reason under it where a click places nothing. The cross and the reason
 * keep their screen size at every zoom.
 */
export interface ObjectGhost {
  readonly container: Container;
  show(view: GhostView | null): void;
  /** The view's zoom changed. */
  rescale(scale: number): void;
  dispose(): void;
}

export function createObjectGhost(elevation: ElevationField): ObjectGhost {
  const container = new Container();
  container.visible = false;
  const ring = new Graphics();
  const body = new Sprite();
  const marker = new Graphics();
  const badge = new Container();
  const cross = new Graphics();
  const back = new Graphics();
  const label = new BitmapText({
    text: '',
    style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fill: LIGHT },
  });
  label.anchor.set(HALF, 0);
  badge.addChild(cross, back, label);
  container.addChild(ring, body, marker, badge);
  /** The sprite the body's texture was drawn from, and the refusal the badge says. */
  let drawnFrom: MapObjectSprite | null = null;
  let said: string | null = null;
  let scale = 1;

  const drawBody = (sprite: MapObjectSprite | null): void => {
    if (sprite === drawnFrom) return;
    drawnFrom = sprite;
    const old = body.texture;
    body.texture = textureOf(sprite) ?? Texture.EMPTY;
    if (old !== Texture.EMPTY) old.destroy(true);
    const frame = sprite?.frames[0];
    body.position.set(frame?.offsetX ?? 0, frame?.offsetY ?? 0);
    marker.clear();
    if (body.texture === Texture.EMPTY) {
      marker
        .poly([0, -MARKER_HALF.y, MARKER_HALF.x, 0, 0, MARKER_HALF.y, -MARKER_HALF.x, 0])
        .fill({ color: LIGHT, alpha: GHOST_ALPHA })
        .stroke({ color: RING_INK, width: MARKER_OUTLINE });
    }
  };
  const drawBadge = (refusal: string | null): void => {
    badge.visible = refusal !== null;
    if (refusal === null || refusal === said) return;
    said = refusal;
    cross.clear();
    for (const width of [CROSS_INK_WIDTH_PX, CROSS_WIDTH_PX]) {
      const colour = width === CROSS_INK_WIDTH_PX ? REFUSE_RED : LIGHT;
      cross
        .moveTo(-CROSS_HALF_PX, -CROSS_HALF_PX)
        .lineTo(CROSS_HALF_PX, CROSS_HALF_PX)
        .moveTo(-CROSS_HALF_PX, CROSS_HALF_PX)
        .lineTo(CROSS_HALF_PX, -CROSS_HALF_PX)
        .stroke({ color: colour, width });
    }
    label.text = refusal;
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
      .stroke({ color: REFUSE_RED, width: LABEL_EDGE_PX });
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
      ring.clear();
      if (view.ring !== null) {
        ring
          .ellipse(0, 0, RING_RADIUS.x, RING_RADIUS.y)
          .stroke({ color: RING_INK, width: RING_INK_WIDTH })
          .ellipse(0, 0, RING_RADIUS.x, RING_RADIUS.y)
          .stroke({ color: view.ring, width: RING_WIDTH });
      }
      drawBadge(view.refusal);
      const at = halfCellToScreen(view.hx, view.hy);
      container.position.set(at.x, at.y - elevation.liftAtNode(view.hx, view.hy));
      badge.scale.set(1 / scale);
    },
    rescale(next) {
      scale = next;
      badge.scale.set(1 / scale);
    },
    dispose() {
      if (body.texture !== Texture.EMPTY) body.texture.destroy(true);
      container.destroy({ children: true });
    },
  };
}

/** The first frame of `sprite` on a canvas of its own, as a texture; null for none or a page the
 *  browser cannot draw from. */
function textureOf(sprite: MapObjectSprite | null): Texture | null {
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
