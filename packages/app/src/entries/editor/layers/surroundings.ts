import { START_SURROUNDINGS_HEXES } from '@open-northland/editor/players';
import { BitmapText, Container, Graphics } from 'pixi.js';
import {
  clippedPolygon,
  dashedOutline,
  hexagonCorners,
  type NodeWorld,
  type WorldBox,
} from '../marks/hexagon.js';
import { seatInk } from '../shell/seat-ink.js';

/** A start of the map as the view draws it: its player's number and colour and its node. */
export interface WorldStart {
  readonly seat: number;
  readonly hx: number;
  readonly hy: number;
  readonly colour: number;
}

/** The layer's look in screen px. Editor design values. */
const WASH_ALPHA = 0.2;
const INK = 0x14110c;
const LINE_PX = 2;
const INK_PX = 2;
const DASH_PX = 8;
const GAP_PX = 5;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
const NUMBER_PX = 13;
const BADGE_RADIUS_PX = 10;
const HALF = 0.5;

/**
 * „Okolice startów”: the ground round each start, {@link START_SURROUNDINGS_HEXES} hexes unless told,
 * washed in its player's colour under the sprites, with a dashed line along its edge and the player's
 * number inside it over them. A closed player's start is not in the world, so it has none.
 */
export interface SurroundingsLayer {
  /** Under the sprites. */
  readonly wash: Graphics;
  /** Over the sprites. */
  readonly marks: Container;
  /** Draw the starts whose ground reaches `within`, their lines only there, sized for zoom `scale`. */
  draw(starts: readonly WorldStart[], scale: number, within: WorldBox): void;
  /** How far round a start its ground reaches, in hexes: the comparison of the starts widens or narrows
   *  it; the next draw shows it. False when it reached that far already. */
  reach(hexes: number): boolean;
  /** Whether the players' numbers show: the Gracze stage draws its own marks on them. */
  numbered(on: boolean): void;
  dispose(): void;
}

/** A start's number on its disc, kept to show the next draw's. */
interface Badge {
  readonly box: Container;
  readonly disc: Graphics;
  readonly number: BitmapText;
}

/** `world` places the nodes; `map` is the box of the map's nodes, past which nothing is drawn. */
export function createSurroundingsLayer(world: NodeWorld, map: WorldBox): SurroundingsLayer {
  const wash = new Graphics();
  const marks = new Container();
  const lines = new Graphics();
  const badges = new Container();
  marks.addChild(lines, badges);
  const pool: Badge[] = [];
  let reachHexes: number = START_SURROUNDINGS_HEXES;

  const badgeAt = (at: number): Badge => {
    const kept = pool[at];
    if (kept !== undefined) return kept;
    const number = new BitmapText({
      text: '',
      style: { fontFamily: NUMBER_FONT, fontSize: NUMBER_PX, fontWeight: 'bold', fill: 0xffffff },
    });
    number.anchor.set(HALF);
    const made = { box: new Container(), disc: new Graphics(), number };
    made.box.addChild(made.disc, number);
    badges.addChild(made.box);
    pool.push(made);
    return made;
  };

  return {
    wash,
    marks,
    draw(starts, scale, within) {
      wash.clear();
      lines.clear();
      let used = 0;
      for (const start of starts) {
        const ring = hexagonCorners(world, start.hx, start.hy, reachHexes);
        const xs = ring.filter((_, index) => index % 2 === 0);
        const ys = ring.filter((_, index) => index % 2 === 1);
        const top = Math.min(...ys);
        if (Math.max(...xs) < within.minX || Math.min(...xs) > within.maxX) continue;
        if (Math.max(...ys) < within.minY || top > within.maxY) continue;
        // The wash and the line both end at the map's edge.
        const washed = clippedPolygon(ring, map);
        if (washed.length > 0) wash.poly(washed).fill({ color: start.colour, alpha: WASH_ALPHA });
        const box = {
          minX: Math.max(within.minX, map.minX),
          maxX: Math.min(within.maxX, map.maxX),
          minY: Math.max(within.minY, map.minY),
          maxY: Math.min(within.maxY, map.maxY),
        };
        const dashes = (graphics: Graphics) =>
          dashedOutline(graphics, ring, DASH_PX / scale, GAP_PX / scale, box);
        dashes(lines).stroke({ color: INK, width: (LINE_PX + INK_PX) / scale });
        dashes(lines).stroke({ color: start.colour, width: LINE_PX / scale });
        const badge = badgeAt(used);
        used += 1;
        badge.box.visible = true;
        badge.disc
          .clear()
          .circle(0, 0, BADGE_RADIUS_PX)
          .fill(start.colour)
          .stroke({ color: INK, width: INK_PX });
        badge.number.text = String(start.seat);
        badge.number.tint = seatInk(start.colour);
        // One number, in the middle, where the Gracze stage's own mark stands.
        const middle = world(start.hx, start.hy);
        badge.box.position.set(middle.x, middle.y);
        badge.box.scale.set(1 / scale);
      }
      for (let at = used; at < pool.length; at++) {
        const spare = pool[at];
        if (spare !== undefined) spare.box.visible = false;
      }
    },
    reach(hexes) {
      if (hexes === reachHexes) return false;
      reachHexes = hexes;
      return true;
    },
    numbered(on) {
      badges.visible = on;
    },
    dispose() {
      wash.destroy();
      marks.destroy({ children: true });
    },
  };
}
