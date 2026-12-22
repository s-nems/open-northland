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

/**
 * The lit openings of the map's own houses, torches and lamps, each body's right over it in the entity
 * layer, and the glow on the walls of those lived in. An object off the screen or out of the night holds
 * no node.
 */
export class ObjectOpenings {
  private readonly pages = new OpeningPages();
  private readonly lit = new Map<MapObjectSprite, OpeningSprites>();
  private readonly shown = new Set<MapObjectSprite>();

  constructor(
    private readonly spriteLayer: Container,
    private readonly tall: Pick<TallObjectLayer, 'litBody'>,
  ) {}

  begin(): void {
    this.shown.clear();
  }

  /** Show the openings of `obj` under a night `level`; `seed` picks when each lights up. */
  show(obj: MapObjectSprite, lights: BodyLights, seed: number, level: number): void {
    const body = this.tall.litBody(obj);
    const frame = obj.frames[0];
    // A tall object the view does not draw shows no light either; flat decor has no node to ask.
    if (frame === undefined || (body === undefined && !obj.decor)) return;
    this.shown.add(obj);
    let openings = this.lit.get(obj);
    if (openings === undefined) {
      openings = new OpeningSprites(this.pages.get({ source: obj.source, frame }, lights), obj.scale);
      const { container } = openings;
      container.position.set(obj.x, obj.y - (obj.lift ?? 0));
      const pass = obj.decor || obj.groundPass === true ? 'ground' : 'sorted';
      container.zIndex = depthKey(obj.x, obj.y) + drawPassDepth(pass) + SHADOW_DEPTH_EPS;
      this.spriteLayer.addChild(container);
      this.lit.set(obj, openings);
    }
    openings.light(seed, level, body?.alpha);
    if (body !== undefined && lights.livedIn)
      body.nightLit = packedNight(lightOn('building', seed, level) * HOUSE_GLOW, true);
  }

  /** Darken every object this frame did not show. */
  end(): void {
    for (const [obj, openings] of this.lit) {
      if (this.shown.has(obj)) continue;
      openings.destroy();
      this.lit.delete(obj);
      const body = this.tall.litBody(obj);
      if (body !== undefined) body.nightLit = 0;
    }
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
