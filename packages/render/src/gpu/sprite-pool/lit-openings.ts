import type { Container, Sprite } from 'pixi.js';
import type { BodyLights } from '../../data/lighting/night-openings.js';
import type { OpeningPages } from '../lighting/opening-page.js';
import { OpeningSprites } from '../lighting/opening-sprites.js';
import type { ResolvedLayer } from './layers/resolved-layer.js';
import type { PlainPooledEntity } from './pooled-entity.js';

interface LitLayer {
  /** The layer and the lights the openings were painted for. */
  readonly layer: ResolvedLayer;
  readonly lights: BodyLights;
  readonly openings: OpeningSprites;
}

/** The lit openings over one layer of each house, in the house's own depth-sorted parent. */
class LitLayers {
  private readonly held = new Map<PlainPooledEntity, LitLayer>();
  private readonly shown = new Set<PlainPooledEntity>();

  constructor(private readonly pages: OpeningPages) {}

  begin(): void {
    this.shown.clear();
  }

  /** Show the openings over the layer in slot `at`; returns the scale it draws at, undefined while it shows
   *  none. */
  show(
    pe: PlainPooledEntity,
    at: number,
    lights: BodyLights,
    seed: number,
    level: number,
    fade: number,
  ): number | undefined {
    const layer = pe.slotLayers[at];
    const sprite = pe.sprites[at];
    if (layer === undefined || sprite === undefined) return undefined;
    let lit = this.held.get(pe);
    if (lit === undefined || lit.lights !== lights || lit.layer.frame !== layer.frame) {
      const pictures = this.pages.get(layer, lights);
      if (pictures === undefined) return undefined;
      lit?.openings.destroy();
      lit = { layer, lights, openings: new OpeningSprites(pictures, layer.scale) };
      this.held.set(pe, lit);
    }
    keepOver(pe.container, sprite, lit.openings.container);
    lit.openings.light(seed, level, fade);
    this.shown.add(pe);
    return layer.scale;
  }

  /** Drop the nodes of every house this frame did not show. */
  end(): void {
    for (const [pe, lit] of this.held) {
      if (this.shown.has(pe)) continue;
      lit.openings.destroy();
      this.held.delete(pe);
    }
  }

  setVisible(visible: boolean): void {
    for (const { openings } of this.held.values()) openings.container.alpha = visible ? 1 : 0;
  }

  destroy(): void {
    this.begin();
    this.end();
  }
}

/**
 * The lit windows, doorways and fires on the bodies the night lights, over each body in its house's own
 * depth-sorted parent, so what stands in front covers them. An open door covers the doorway of its body, so
 * it shows the same light in its own px. A body off the screen or out of the night holds no node.
 */
export class LitOpenings {
  private readonly bodies: LitLayers;
  private readonly doors: LitLayers;

  constructor(private readonly pages: OpeningPages) {
    this.bodies = new LitLayers(pages);
    this.doors = new LitLayers(pages);
  }

  begin(): void {
    this.pages.beginFrame();
    this.bodies.begin();
    this.doors.begin();
  }

  /** Show `pe`'s openings under a night `level`, as far as `fade` leaves its lamps burning; `seed` picks when
   *  each lights up. Returns the scale the body draws at, undefined while it shows none. */
  show(
    pe: PlainPooledEntity,
    lights: BodyLights,
    seed: number,
    level: number,
    fade: number,
  ): number | undefined {
    const scale = this.bodies.show(pe, pe.slotLayers.findIndex(isBody), lights, seed, level, fade);
    if (scale === undefined) return undefined;
    const door = pe.slotLayers.findIndex(isOpenDoor);
    if (door >= 0) this.doors.show(pe, door, lights, seed, level, fade);
    return scale;
  }

  end(): void {
    this.bodies.end();
    this.doors.end();
  }

  /** Hide the openings from a view drawn by day, or show them again. */
  setVisible(visible: boolean): void {
    this.bodies.setVisible(visible);
    this.doors.setVisible(visible);
  }

  destroy(): void {
    this.bodies.destroy();
    this.doors.destroy();
  }
}

/** The layer that is the body itself, not a shadow, a ground overlay or a moving part. */
function isBody(layer: ResolvedLayer): boolean {
  return layer.shadow !== true && layer.boundsExempt !== true;
}

function isOpenDoor(layer: ResolvedLayer): boolean {
  return layer.openDoor === true;
}

/** Keep `over` drawn right after `under`: a rebind may add or reorder the entity's sprites. */
function keepOver(parent: Container, under: Sprite, over: Container): void {
  const at = parent.children.indexOf(under);
  if (parent.children[at + 1] === over) return;
  if (over.parent === parent) parent.removeChild(over);
  parent.addChildAt(over, parent.children.indexOf(under) + 1);
}
