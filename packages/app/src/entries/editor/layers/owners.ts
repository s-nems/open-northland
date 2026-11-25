import { type ElevationField, isIndoorSettler, ONE, projectTile } from '@open-northland/render';
import {
  entityById,
  indexesOf,
  type SnapshotIndexSpec,
  TileBuckets,
  type WorldSnapshot,
} from '@open-northland/sim';
import { BitmapText, Container, Graphics, GraphicsContext } from 'pixi.js';
import { ownerPlayerOf, positionOf } from '../../../game/snapshot/index.js';
import type { NodeRange } from './range.js';

/** A pennant (UI.md "View layers") in screen px at every zoom: a flag on a short pole, filled with the
 *  owner's colour inside a dark outline, the owner's number in it; zoomed out, a smaller flag without
 *  its number. Editor design values. */
const POLE_PX = 13;
const FLAG_W_PX = 13;
const FLAG_H_PX = 11;
const POLE_WIDTH_PX = 2;
const OUTLINE_PX = 1.5;
const SMALL_SCALE = 0.55;
const INK = 0x14110c;
const LIGHT_INK = 0xfff6de;
const WHITE = 0xffffff;
const NUMBER_PX = 10;
const NUMBER_FONT = 'Alegreya Sans, sans-serif';
const HALF = 0.5;
/** A flag this light or lighter takes the dark outline and number, a darker one the light ones: the
 *  relative luminance between the two inks' contrast with it. */
const LIGHT_FLAG_LUMINANCE = 0.4;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const BYTE = 0xff;
const LUMA = { red: 0.2126, green: 0.7152, blue: 0.0722 } as const;
/** A node's tile coordinates: two nodes a cell either way. */
const NODES_PER_TILE = 2;

/** The owned things by where they stand, as ids, so a draw reads only the buckets of the range. */
const OWNED_THINGS: SnapshotIndexSpec<TileBuckets<number>> = {
  name: 'editor owner pennants',
  reads: { values: ['Owner', 'Position'] },
  empty: () => new TileBuckets(),
  differs: (held, fresh) => held.differenceFrom(fresh),
  add: (buckets, e) => {
    const at = positionOf(e);
    if (at !== undefined && ownerPlayerOf(e) !== undefined) buckets.set(e.id, e.id, at.x / ONE, at.y / ONE);
  },
  remove: (buckets, e) => {
    buckets.delete(e.id);
  },
};

function luminance(colour: number): number {
  return (
    (LUMA.red * ((colour >> RED_SHIFT) & BYTE) +
      LUMA.green * ((colour >> GREEN_SHIFT) & BYTE) +
      LUMA.blue * (colour & BYTE)) /
    BYTE
  );
}

/** The inks of a flag of `colour`: a dark outline and number on a light flag, light ones on a dark
 *  flag, so a black player's pennant still shows on a dark map. */
export function pennantInk(colour: number): number {
  return luminance(colour) >= LIGHT_FLAG_LUMINANCE ? INK : LIGHT_INK;
}

/** A pennant's pole and flag in screen px, its pole's foot at the origin. */
function pennantShape(colour: number): GraphicsContext {
  const ink = pennantInk(colour);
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
  snapshot: WorldSnapshot,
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
      style: { fontFamily: NUMBER_FONT, fontSize: NUMBER_PX, fontWeight: 'bold', fill: WHITE },
    });
    number.anchor.set(HALF);
    number.position.set(FLAG_W_PX / 2, -POLE_PX + FLAG_H_PX / 2);
    const pennant = { container: new Container(), flag, number };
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
      // A tile reaches a node past the range's own either way.
      const box = {
        minX: range.x0 / NODES_PER_TILE - 1,
        maxX: range.x1 / NODES_PER_TILE + 1,
        minY: range.y0 / NODES_PER_TILE - 1,
        maxY: range.y1 / NODES_PER_TILE + 1,
      };
      const count = indexesOf(snapshot).get(OWNED_THINGS).collect(box, found);
      const wanted = new Set<number>();
      for (let i = 0; i < count; i++) {
        const id = found[i] ?? -1;
        const thing = entityById(snapshot, id);
        const at = thing === undefined ? undefined : positionOf(thing);
        const player = thing === undefined ? undefined : ownerPlayerOf(thing);
        if (thing === undefined || at === undefined || player === undefined) continue;
        if (isIndoorSettler(snapshot, thing.components)) continue;
        wanted.add(id);
        if (shown.has(id)) continue;
        const pennant = spare.pop() ?? makePennant();
        const colour = colourOf(player);
        pennant.flag.context = shapeOf(colour);
        pennant.number.text = String(player);
        pennant.number.tint = pennantInk(colour);
        const foot = projectTile(elevation, at.x / ONE, at.y / ONE);
        pennant.container.position.set(foot.x, foot.y);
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
