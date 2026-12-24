import type { Container } from 'pixi.js';
import { HOUSE_GLOW, lightOn } from '../../data/lighting/light-sites.js';
import type { BodyLights } from '../../data/lighting/night-openings.js';
import { depthKey } from '../../data/projection/index.js';
import { drawPassDepth, SHADOW_DEPTH_EPS } from '../../data/scene/index.js';
import { packedNight } from '../lighting/night-mask.js';
import { OpeningPages } from '../lighting/opening-page.js';
import { OpeningSprites } from '../lighting/opening-sprites.js';
import type { MapObjectSprite } from './map-object-sprite.js';
import type { TallObjectLayer } from './tall-blocks.js';

interface LitObject {
  /** The lights the openings were painted for. */
  readonly lights: BodyLights;
  readonly openings: OpeningSprites;
}

/**
 * The lit openings of the map's own houses, torches and lamps, each body's right over it in the entity
 * layer, and the glow on the walls of those lived in. An object off the screen or out of the night holds
 * no node.
 */
export class ObjectOpenings {
  private readonly pages = new OpeningPages();
  private readonly lit = new Map<MapObjectSprite, LitObject>();
  private readonly shown = new Set<MapObjectSprite>();

  constructor(
    private readonly spriteLayer: Container,
    private readonly tall: Pick<TallObjectLayer, 'litMember'>,
  ) {}

  begin(): void {
    this.shown.clear();
    this.pages.beginFrame();
  }

  /** Show the openings of `obj` under a night `level`; `seed` picks when each lights up. False while the
   *  object shines no light: no view draws it, the viewer only remembers it, or its picture waits to be
   *  painted. */
  show(obj: MapObjectSprite, lights: BodyLights, seed: number, level: number): boolean {
    const member = this.tall.litMember(obj);
    // Flat decor has no node to ask.
    if (member === undefined ? !obj.decor : !member.watched) return false;
    if (lights.groups.length === 0) return true;
    let lit = this.lit.get(obj);
    if (lit?.lights !== lights) {
      const openings = this.mint(obj, lights);
      if (openings === undefined) return false;
      lit?.openings.destroy();
      lit = { lights, openings };
      this.lit.set(obj, lit);
    }
    this.shown.add(obj);
    lit.openings.light(seed, level, member?.body.alpha);
    if (member !== undefined && lights.livedIn)
      member.body.nightLit = packedNight(lightOn('building', seed, level) * HOUSE_GLOW, true);
    return true;
  }

  private mint(obj: MapObjectSprite, lights: BodyLights): OpeningSprites | undefined {
    const frame = obj.frames[0];
    if (frame === undefined) return undefined;
    const pictures = this.pages.get({ source: obj.source, frame }, lights);
    if (pictures === undefined) return undefined;
    const openings = new OpeningSprites(pictures, obj.scale);
    const { container } = openings;
    container.position.set(obj.x, obj.y - (obj.lift ?? 0));
    const pass = obj.decor || obj.groundPass === true ? 'ground' : 'sorted';
    container.zIndex = depthKey(obj.x, obj.y) + drawPassDepth(pass) + SHADOW_DEPTH_EPS;
    this.spriteLayer.addChild(container);
    return openings;
  }

  /** Darken every object this frame did not show. */
  end(): void {
    for (const [obj, { openings }] of this.lit) {
      if (this.shown.has(obj)) continue;
      openings.destroy();
      this.lit.delete(obj);
      const member = this.tall.litMember(obj);
      if (member !== undefined) member.body.nightLit = 0;
    }
  }

  /** Hide the openings from a view drawn by day, or show them again. */
  setVisible(visible: boolean): void {
    for (const { openings } of this.lit.values()) openings.container.alpha = visible ? 1 : 0;
  }

  clear(): void {
    this.begin();
    this.end();
  }

  /** {@link clear} for good: also frees the painted pages. */
  destroy(): void {
    this.clear();
    this.pages.destroy();
  }
}
