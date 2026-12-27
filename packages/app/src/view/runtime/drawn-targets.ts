import {
  type EntityBounds,
  type MapObjectSprite,
  mapObjectBounds,
  mapObjectPixelHit,
  type WorldRenderer,
} from '@open-northland/render';

/** Where an entity is drawn, for the picks over it: the pooled sprite, or the map's own static quad for
 *  a harvestable the pool skips. */
export interface DrawnTargets {
  readonly boundsOf: (ref: number) => EntityBounds | undefined;
  readonly pixelHitOf: (ref: number, wx: number, wy: number) => boolean | undefined;
}

export function createDrawnTargets(
  renderer: Pick<WorldRenderer, 'entityBounds' | 'entityPixelHit'>,
  staticSprite: ((ref: number) => MapObjectSprite | undefined) | undefined,
  tick: () => number,
): DrawnTargets {
  return {
    boundsOf: (ref) => {
      const sprite = staticSprite?.(ref);
      return sprite === undefined ? renderer.entityBounds(ref) : mapObjectBounds(sprite, tick());
    },
    pixelHitOf: (ref, wx, wy) => {
      const sprite = staticSprite?.(ref);
      return sprite === undefined
        ? renderer.entityPixelHit(ref, wx, wy)
        : mapObjectPixelHit(sprite, tick(), wx, wy);
    },
  };
}
