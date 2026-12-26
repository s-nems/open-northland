import { diplomacyStance, Health, ownerOf, Position, Settler, Vehicle } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { CombatIndex } from '../conflict/combat-index.js';
import type { SystemContext } from '../context.js';

/** Gameplay tuning: 12 map points (six visual cells along either map axis). Automatic gates close and
 * wall foundations pause rebuilding while a living enemy settler (civilians included) or vehicle of a
 * player at war stands that near; buildings and wildlife do not count. */
export const GATE_ENEMY_NEAR_POINTS = 12;

/**
 * The one nearby-enemy question shared by automatic gates and wall foundations. The presence index is
 * built on the first question and kept for the caller's pass or tick, so a quiet world pays nothing and a
 * pass with many gates or foundations pays for one build.
 */
export class EnemyProximity {
  private index: CombatIndex | undefined;

  constructor(
    private readonly world: World,
    private readonly ctx: SystemContext,
    private readonly terrain: TerrainGraph,
  ) {}

  /** Whether a living enemy of `owner` stands within `radius` map points of `(hx, hy)`. */
  near(owner: number, hx: number, hy: number, radius: number = GATE_ENEMY_NEAR_POINTS): boolean {
    let index = this.index;
    if (index === undefined) {
      index = new CombatIndex(this.world, this.ctx, this.terrain, 'presence');
      this.index = index;
    }
    return (
      index.nearest(
        hx,
        hy,
        0,
        radius,
        (candidate) => {
          const enemy = ownerOf(this.world, candidate);
          return (
            enemy !== undefined &&
            enemy !== owner &&
            diplomacyStance(this.world, enemy, owner) === 'enemy' &&
            (this.world.has(candidate, Settler) || this.world.has(candidate, Vehicle)) &&
            (this.world.tryGet(candidate, Health)?.hitpoints ?? 0) > 0
          );
        },
        owner,
        'hex',
      ) !== null
    );
  }

  /** {@link near} measured from the anchored entity `e`, false when it has no position. */
  nearAnchored(owner: number, e: Entity, radius: number = GATE_ENEMY_NEAR_POINTS): boolean {
    const pos = this.world.tryGet(e, Position);
    if (pos === undefined) return false;
    const { hx, hy } = nodeOfPosition(pos.x, pos.y);
    return this.near(owner, hx, hy, radius);
  }
}
