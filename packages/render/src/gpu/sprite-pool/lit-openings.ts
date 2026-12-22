import { Container, type Sprite, type Texture } from 'pixi.js';
import type { BodyLights } from '../../data/lighting/night-openings.js';
import { OPENING_PAD, type OpeningPages } from '../lighting/opening-page.js';
import { SelectionSprite } from '../selection/sprite-effect.js';
import { worldBatched } from '../world-batch/batcher.js';
import type { ResolvedLayer } from './layers/resolved-layer.js';
import type { PlainPooledEntity } from './pooled-entity.js';

/** A share is drawn in steps of this, so a fade repacks an opening's quad only when it shows. */
const SHARE_STEPS = 64;
/** The packed `aNight` of a texel the night leaves in its own colour. */
const FULLY_LIT = 1;

interface LitBody {
  readonly pe: PlainPooledEntity;
  readonly container: Container;
  /** The body layer and the lights the sprites were placed for. */
  layer: ResolvedLayer;
  lights: BodyLights;
  sprites: SelectionSprite[];
  share: number;
}

/**
 * The lit windows, doorways and fires on the bodies the night lights, over each body in its house's own
 * depth-sorted parent, so what stands in front covers them. They mark the lit mask, so the night leaves
 * them bright. A body off the screen or out of the night holds no node.
 */
export class LitOpenings {
  private readonly bodies = new Map<PlainPooledEntity, LitBody>();
  private readonly shown = new Set<PlainPooledEntity>();

  constructor(private readonly pages: OpeningPages) {}

  begin(): void {
    this.shown.clear();
  }

  /** Show `pe`'s openings at `share` of their light, 0..1. */
  show(pe: PlainPooledEntity, lights: BodyLights, share: number): void {
    const at = bodyLayerOf(pe);
    const layer = pe.slotLayers[at];
    const sprite = pe.sprites[at];
    if (layer === undefined || sprite === undefined) return;
    this.shown.add(pe);
    let lit = this.bodies.get(pe);
    if (lit === undefined) {
      lit = { pe, container: new Container(), layer, lights, sprites: [], share: 0 };
      this.bodies.set(pe, lit);
      this.fill(lit, this.pages.get(layer, lights));
    } else if (lit.lights !== lights || lit.layer.frame !== layer.frame) {
      for (const old of lit.container.removeChildren()) old.destroy();
      Object.assign(lit, { layer, lights, sprites: [], share: 0 });
      this.fill(lit, this.pages.get(layer, lights));
    }
    keepOver(pe.container, sprite, lit.container);
    const stepped = Math.round(share * SHARE_STEPS) / SHARE_STEPS;
    if (stepped === lit.share) return;
    lit.share = stepped;
    for (const opening of lit.sprites) opening.alpha = stepped;
  }

  /** Drop the nodes of every body this frame did not show. */
  end(): void {
    for (const [pe, lit] of this.bodies) {
      if (this.shown.has(pe)) continue;
      if (!lit.container.destroyed) lit.container.destroy({ children: true });
      this.bodies.delete(pe);
    }
  }

  private fill(lit: LitBody, textures: readonly Texture[]): void {
    const { scale } = lit.layer;
    textures.forEach((texture, i) => {
      const bounds = lit.lights.openings[i]?.bounds;
      if (bounds === undefined) return;
      const sprite = worldBatched(new SelectionSprite(texture));
      sprite.position.set((bounds.left - OPENING_PAD) * scale, (bounds.top - OPENING_PAD) * scale);
      sprite.scale.set(scale);
      sprite.nightLit = FULLY_LIT;
      sprite.alpha = 0;
      lit.sprites.push(sprite);
      lit.container.addChild(sprite);
    });
  }

  destroy(): void {
    for (const lit of this.bodies.values()) {
      if (!lit.container.destroyed) lit.container.destroy({ children: true });
    }
    this.bodies.clear();
    this.shown.clear();
  }
}

/** The slot of the layer that is the body itself, not a shadow, a ground overlay or a moving part. */
function bodyLayerOf(pe: PlainPooledEntity): number {
  return pe.slotLayers.findIndex((layer) => layer.shadow !== true && layer.boundsExempt !== true);
}

/** Keep `over` drawn right after `body`: a rebind may add or reorder the entity's sprites. */
function keepOver(parent: Container, body: Sprite, over: Container): void {
  const at = parent.children.indexOf(body);
  if (parent.children[at + 1] === over) return;
  if (over.parent === parent) parent.removeChild(over);
  parent.addChildAt(over, parent.children.indexOf(body) + 1);
}
