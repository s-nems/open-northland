import { type ElevationField, isIndoorSettler, ONE, projectTile } from '@open-northland/render';
import { entityById, indexesOf, type WorldSnapshot } from '@open-northland/sim';
import { ownerPlayerOf, placedPositionOf } from '@open-northland/world/game/snapshot/index';
import { BitmapText, Container, Graphics, GraphicsContext } from 'pixi.js';
import { seatInk } from '../shell/seat-ink.js';
import { LABEL_FONT } from './map-label.js';
import { placedThings, tilesOf } from './placed-things.js';
import type { NodeRange } from './range.js';

/** A pennant in screen px at every zoom: a flag on a short pole, filled with the
 *  owner's colour inside a dark outline, the owner's number in it; zoomed out, a smaller flag without
 *  its number. Editor design values. */
const POLE_PX = 13;
const FLAG_W_PX = 13;
const FLAG_H_PX = 11;
const POLE_WIDTH_PX = 2;
const OUTLINE_PX = 1.5;
const SMALL_SCALE = 0.55;
const WHITE = 0xffffff;
const NUMBER_PX = 10;
const HALF = 0.5;

/** The owned things by where they stand. */
const OWNED_THINGS = placedThings(
  'editor owner pennants',
  { values: ['Owner'] },
  (thing) => ownerPlayerOf(thing) !== undefined,
);

/** A pennant's pole and flag in screen px, its pole's foot at the origin. */
function pennantShape(colour: number): GraphicsContext {
  const ink = seatInk(colour);
  return new GraphicsContext()
    .moveTo(0, 0)
    .lineTo(0, -POLE_PX)
    .stroke({ color: ink, width: POLE_WIDTH_PX })
    .rect(0, -POLE_PX, FLAG_W_PX, FLAG_H_PX)
    .fill(colour)
    .stroke({ color: ink, width: OUTLINE_PX });
}

interface Pennant {
  readonly container: Container;
  readonly flag: Graphics;
  readonly number: BitmapText;
  /** The owner, its colour and the fixed-point feet it was last drawn for: an edit moves or re-owns a
   *  thing under the same id. */
  player: number;
  colour: number;
  x: number;
  y: number;
}

/**
 * „Właściciele”: a pennant over every owned thing of the world's snapshot in the range, its pole's foot
 * at the thing's feet, drawn over the sprites, in the colour `colourOf` gives its owner. A thing indoors
 * draws no sprite, so it gets no pennant.
 */
export interface OwnersLayer {
  readonly container: Container;
  draw(range: NodeRange): void;
  /** Size the pennants for `scale` and number them from `numbered`. */
  rescale(scale: number, numbered: boolean): void;
  dispose(): void;
}

export function createOwnersLayer(
  snapshotNow: () => WorldSnapshot,
  elevation: ElevationField,
  colourOf: (player: number) => number,
): OwnersLayer {
  const container = new Container();
  const shapes = new Map<number, GraphicsContext>();
  const shapeOf = (colour: number): GraphicsContext => {
    let shape = shapes.get(colour);
    if (shape === undefined) {
      shape = pennantShape(colour);
      shapes.set(colour, shape);
    }
    return shape;
  };
  const shown = new Map<number, Pennant>();
  const spare: Pennant[] = [];
  let size = { scale: 1, numbered: true };
  const makePennant = (): Pennant => {
    const flag = new Graphics();
    const number = new BitmapText({
      text: '',
      // White, tinted to the ink that reads on the flag.
      style: { fontFamily: LABEL_FONT, fontSize: NUMBER_PX, fontWeight: 'bold', fill: WHITE },
    });
    number.anchor.set(HALF);
    number.position.set(FLAG_W_PX / 2, -POLE_PX + FLAG_H_PX / 2);
    const pennant = { container: new Container(), flag, number, player: -1, colour: -1, x: 0, y: 0 };
    pennant.container.addChild(flag, number);
    container.addChild(pennant.container);
    return pennant;
  };
  const fit = (pennant: Pennant): void => {
    pennant.container.scale.set((size.numbered ? 1 : SMALL_SCALE) / size.scale);
    pennant.number.visible = size.numbered;
  };
  const found: number[] = [];
  return {
    container,
    draw(range) {
      const snapshot = snapshotNow();
      const count = indexesOf(snapshot).get(OWNED_THINGS).collect(tilesOf(range), found);
      const wanted = new Set<number>();
      for (let i = 0; i < count; i++) {
        const id = found[i] ?? -1;
        const thing = entityById(snapshot, id);
        const at = thing === undefined ? undefined : placedPositionOf(thing);
        const player = thing === undefined ? undefined : ownerPlayerOf(thing);
        if (thing === undefined || at === undefined || player === undefined) continue;
        if (isIndoorSettler(snapshot, thing.components)) continue;
        wanted.add(id);
        const colour = colourOf(player);
        const held = shown.get(id);
        const same = held?.player === player && held.colour === colour;
        if (same && held.x === at.x && held.y === at.y) continue;
        const pennant = held ?? spare.pop() ?? makePennant();
        if (!same) {
          pennant.flag.context = shapeOf(colour);
          pennant.number.text = String(player);
          pennant.number.tint = seatInk(colour);
          pennant.player = player;
          pennant.colour = colour;
        }
        const foot = projectTile(elevation, at.x / ONE, at.y / ONE);
        pennant.container.position.set(foot.x, foot.y);
        pennant.x = at.x;
        pennant.y = at.y;
        pennant.container.visible = true;
        fit(pennant);
        shown.set(id, pennant);
      }
      for (const [id, pennant] of shown) {
        if (wanted.has(id)) continue;
        pennant.container.visible = false;
        spare.push(pennant);
        shown.delete(id);
      }
    },
    rescale(scale, numbered) {
      size = { scale, numbered };
      for (const pennant of shown.values()) fit(pennant);
    },
    dispose() {
      container.destroy({ children: true });
      for (const shape of shapes.values()) shape.destroy();
    },
  };
}
