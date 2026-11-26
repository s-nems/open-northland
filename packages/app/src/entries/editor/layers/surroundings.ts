import { START_SURROUNDINGS_HEXES } from '@open-northland/editor/players';
import { BitmapText, Container, Graphics } from 'pixi.js';
import { dashedOutline, hexagonCorners, type NodeWorld } from '../marks/hexagon.js';
import { seatInk } from '../shell/seat-ink.js';

/** A start of the map as the view draws it: its player's number and colour and its node. */
export interface WorldStart {
  readonly seat: number;
  readonly hx: number;
  readonly hy: number;
  readonly colour: number;
}

/** The layer's look in screen px. Editor design values after the mockup's surroundings. */
const WASH_ALPHA = 0.2;
const INK = 0x14110c;
const LINE_PX = 2;
const INK_PX = 2;
const DASH_PX = 8;
const GAP_PX = 5;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
const NUMBER_PX = 13;
const BADGE_RADIUS_PX = 10;
/** The number stands inside the ring, this far under its top edge. */
const NUMBER_INSET_PX = 18;
const HALF = 0.5;

/**
 * „Okolice startów” (UI.md "View layers"): the ground {@link START_SURROUNDINGS_HEXES} round each start
 * washed in its player's colour under the sprites, with a dashed line along its edge and the player's
 * number inside it over them. A closed player's start is not in the world, so it has none.
 */
export interface SurroundingsLayer {
  /** Under the sprites. */
  readonly wash: Graphics;
  /** Over the sprites. */
  readonly marks: Container;
  draw(starts: readonly WorldStart[], scale: number): void;
  dispose(): void;
}

export function createSurroundingsLayer(world: NodeWorld): SurroundingsLayer {
  const wash = new Graphics();
  const marks = new Container();
  const lines = new Graphics();
  const badges = new Container();
  marks.addChild(lines, badges);
  return {
    wash,
    marks,
    draw(starts, scale) {
      wash.clear();
      lines.clear();
      for (const badge of badges.removeChildren()) badge.destroy({ children: true });
      for (const start of starts) {
        const ring = hexagonCorners(world, start.hx, start.hy, START_SURROUNDINGS_HEXES);
        wash.poly(ring).fill({ color: start.colour, alpha: WASH_ALPHA });
        const dashes = (graphics: Graphics) => dashedOutline(graphics, ring, DASH_PX / scale, GAP_PX / scale);
        dashes(lines).stroke({ color: INK, width: (LINE_PX + INK_PX) / scale });
        dashes(lines).stroke({ color: start.colour, width: LINE_PX / scale });
        const top = Math.min(...ring.filter((_, index) => index % 2 === 1));
        const badge = new Container();
        const disc = new Graphics()
          .circle(0, 0, BADGE_RADIUS_PX)
          .fill(start.colour)
          .stroke({ color: INK, width: INK_PX });
        const number = new BitmapText({
          text: String(start.seat),
          style: { fontFamily: NUMBER_FONT, fontSize: NUMBER_PX, fontWeight: 'bold', fill: 0xffffff },
        });
        number.anchor.set(HALF);
        number.tint = seatInk(start.colour);
        badge.addChild(disc, number);
        badge.position.set(world(start.hx, start.hy).x, top + NUMBER_INSET_PX / scale);
        badge.scale.set(1 / scale);
        badges.addChild(badge);
      }
    },
    dispose() {
      wash.destroy();
      marks.destroy({ children: true });
    },
  };
}
