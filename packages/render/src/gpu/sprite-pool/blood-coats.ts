import { SelectionSprite } from '../selection/sprite-effect.js';
import type { PooledEntity } from './pooled-entity.js';

/** Lay the packed blood coat and frost over `pe`'s body layers. */
export function coatBody(pe: PooledEntity, blood: number, frost: number): void {
  for (let i = 0; i < pe.sprites.length; i++) {
    const sprite = pe.sprites[i];
    if (sprite === undefined) continue;
    const excluded = (!pe.paletted && pe.pickExempt[i]) || ('glow' in sprite && sprite.glow === true);
    if (!(sprite instanceof SelectionSprite)) continue;
    sprite.bloodEffect = excluded ? 0 : blood;
    sprite.frostEffect = excluded ? 0 : frost;
  }
}

export function clearBloodCoat(pe: PooledEntity): void {
  for (const sprite of pe.sprites) if (sprite instanceof SelectionSprite) sprite.bloodEffect = 0;
}
