import { flameSeed, LIGHT_LOOKS, type LightSiteList, roomStrength } from '../../data/lighting/light-sites.js';
import { type BodyLights, bodyLights } from '../../data/lighting/night-openings.js';
import { screenToCell, type Viewport } from '../../data/projection/index.js';
import type { MapObjectSprite } from './map-object-sprite.js';
import type { ObjectOpenings } from './object-openings.js';

/** A fire's pool reaches this far past its anchor, world px: one just off screen still lights its edge. */
const LIGHT_REACH_PX = LIGHT_LOOKS.fire.radius;
/** A fire's flicker seed packs its rounded x into the low bits and y above them. */
const SEED_Y_SHIFT = 16;
/** How far under its flame the ground a torch lights lies at most, body px. Approximation: the height of the
 *  standing torches; a post round a meeting place is shorter. */
const TORCH_HEIGHT_PX = 70;
/** A block key is `by * BLOCK_ROW_STRIDE + bx`; no map is this many blocks wide. */
const BLOCK_ROW_STRIDE = 1 << 16;
/** Where a map's author stood the fire that burns in a torch, from the middle of the torch's drawn flame:
 *  this far to a side, above it and below it at most, world px. */
const FIRE_ASIDE_PX = 24;
const FIRE_ABOVE_PX = 60;
const FIRE_BELOW_PX = 40;

/** Where a flame stands, lifted by its ground, world px. */
export interface FlamePoint {
  readonly x: number;
  readonly y: number;
}

/** A burning object with what a frame reads of it, worked out once when it is added. */
interface Burning {
  readonly obj: MapObjectSprite;
  readonly col: number;
  readonly row: number;
  readonly seed: number;
  /** What it lights by without the flames another object burns in; undefined for nothing. */
  light: MapObjectSprite['light'];
  /** The flames placed when {@link light} was worked out. */
  flames: number;
}

/** Where the flame of a burning object stands. */
export function flamePoint({ x, y, lift = 0 }: MapObjectSprite): FlamePoint {
  return { x, y: y - lift };
}

/** The map's burning objects in square blocks of world px, so a frame reads only the blocks on screen. */
export class ObjectLightIndex {
  private readonly blocks = new Map<number, Map<MapObjectSprite, Burning>>();
  /** The flames standing on the map, which burn in place of a torch's own. */
  private readonly flames = new Map<MapObjectSprite, FlamePoint>();
  /** The flames the map's script may yet stand: a torch waits for its own unlit. */
  private awaited: readonly FlamePoint[] = [];
  /** Counts the changes to both, so a torch looks for its flame again only after one. */
  private flameChanges = 0;
  /** The lights of a body without some of its flames, by which openings are left. */
  private readonly parts = new Map<BodyLights, Map<string, BodyLights>>();

  constructor(private readonly blockPx: number) {}

  add(obj: MapObjectSprite): void {
    if (obj.burns === true) {
      this.flames.set(obj, flamePoint(obj));
      this.flameChanges++;
    }
    if (obj.light === undefined) return;
    const key = this.keyAt(obj.x, obj.y);
    let block = this.blocks.get(key);
    if (block === undefined) {
      block = new Map();
      this.blocks.set(key, block);
    }
    const { col, row } = screenToCell(obj.x, obj.y);
    const seed = Math.round(obj.x) ^ (Math.round(obj.y) << SEED_Y_SHIFT);
    block.set(obj, { obj, col, row, seed, light: obj.light, flames: -1 });
  }

  remove(obj: MapObjectSprite): void {
    if (this.flames.delete(obj)) this.flameChanges++;
    if (obj.light === undefined) return;
    this.blocks.get(this.keyAt(obj.x, obj.y))?.delete(obj);
  }

  /** Leave the torches at `points` unlit until a flame stands in them. */
  awaitFlames(points: readonly FlamePoint[]): void {
    this.awaited = points;
    this.flameChanges++;
  }

  clear(): void {
    this.blocks.clear();
    this.flames.clear();
    this.parts.clear();
    this.awaited = [];
    this.flameChanges++;
  }

  /** Append the lights within reach of `vp` under a night `level` to `out` and show the openings they
   *  come from in `openings`, those on ground the viewer has explored when `explored` gates it. */
  collect(
    vp: Viewport,
    level: number,
    out: LightSiteList,
    openings: Pick<ObjectOpenings, 'show'>,
    explored?: (tileX: number, tileY: number) => boolean,
  ): void {
    if (this.blocks.size === 0) return;
    const minBX = Math.floor((vp.minX - LIGHT_REACH_PX) / this.blockPx);
    const maxBX = Math.floor((vp.maxX + LIGHT_REACH_PX) / this.blockPx);
    const minBY = Math.floor((vp.minY - LIGHT_REACH_PX) / this.blockPx);
    const maxBY = Math.floor((vp.maxY + LIGHT_REACH_PX) / this.blockPx);
    for (let by = minBY; by <= maxBY; by++) {
      for (let bx = minBX; bx <= maxBX; bx++) {
        const block = this.blocks.get(by * BLOCK_ROW_STRIDE + bx);
        if (block === undefined) continue;
        for (const burning of block.values()) {
          const { obj, col, row, seed } = burning;
          if (explored !== undefined && !explored(col, row)) continue;
          const light = this.ownLight(burning);
          const y = obj.y - (obj.lift ?? 0);
          if (light === 'fire') out.push('fire', seed, obj.x, y);
          if (light === undefined || light === 'fire' || !openings.show(obj, light, seed, level)) continue;
          out.pushBody(light, seed, level, obj.x, y, obj.scale);
          if (light.livedIn) out.push('building', seed, obj.x, y);
          else lightUnderFlames(obj, light, seed, level, y, out);
        }
      }
    }
  }

  private ownLight(burning: Burning): MapObjectSprite['light'] {
    if (burning.flames === this.flameChanges) return burning.light;
    burning.flames = this.flameChanges;
    const { obj } = burning;
    if (obj.light !== undefined && obj.light !== 'fire' && obj.burns !== true)
      burning.light = this.withoutBurning(obj.light, obj);
    return burning.light;
  }

  /** `light` without the flames a placed or an awaited one burns in; undefined when nothing is left. */
  private withoutBurning(light: BodyLights, obj: MapObjectSprite): BodyLights | undefined {
    const { x, y } = flamePoint(obj);
    const own = light.openings.filter(({ kind, bounds }) => {
      if (kind !== 'fire') return true;
      const flameX = x + (bounds.left + bounds.width / 2) * obj.scale;
      const flameY = y + (bounds.top + bounds.height / 2) * obj.scale;
      const holds = (flame: FlamePoint): boolean => {
        const down = flame.y - flameY;
        return Math.abs(flame.x - flameX) <= FIRE_ASIDE_PX && down >= -FIRE_ABOVE_PX && down <= FIRE_BELOW_PX;
      };
      return !this.awaited.some(holds) && !anyOf(this.flames.values(), holds);
    });
    if (own.length === light.openings.length) return light;
    if (own.length === 0) return undefined;
    let parts = this.parts.get(light);
    if (parts === undefined) {
      parts = new Map();
      this.parts.set(light, parts);
    }
    const left = own.map((opening) => light.openings.indexOf(opening)).join();
    let part = parts.get(left);
    if (part === undefined) {
      part = bodyLights(own);
      parts.set(left, part);
    }
    return part;
  }

  private keyAt(x: number, y: number): number {
    return Math.floor(y / this.blockPx) * BLOCK_ROW_STRIDE + Math.floor(x / this.blockPx);
  }
}

function anyOf<T>(values: Iterable<T>, holds: (value: T) => boolean): boolean {
  for (const value of values) if (holds(value)) return true;
  return false;
}

/** Light the ground under each flame of a body nobody lives in, at `y` its lifted anchor: a torch's foot, or
 *  the pit of a fire lying on the ground. */
function lightUnderFlames(
  obj: MapObjectSprite,
  { sources }: BodyLights,
  seed: number,
  level: number,
  y: number,
  out: LightSiteList,
): void {
  const frame = obj.frames[0];
  if (frame === undefined) return;
  const foot = frame.offsetY + frame.height;
  sources.forEach((flame, i) => {
    if (flame.kind !== 'flame') return;
    const under = Math.min(flame.y + TORCH_HEIGHT_PX, foot);
    const x = obj.x + flame.x * obj.scale;
    const strength = roomStrength(flame, seed, level);
    out.push('torch', flameSeed(seed, i), x, y + under * obj.scale, 0, strength);
  });
}
