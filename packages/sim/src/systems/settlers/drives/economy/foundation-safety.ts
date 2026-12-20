import { ownerOf, WallFoundation } from '../../../../components/index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { TerrainGraph } from '../../../../nav/terrain/index.js';
import type { SystemContext } from '../../../context.js';
import { EnemyProximity } from '../../../palisades/enemy-near.js';

/**
 * Whether a wall foundation must wait before builders work on it. The enemy index is built on the first
 * foundation asked about and kept for the planner pass; each site's answer is remembered for the pass.
 */
export class WallFoundationSafety {
  private threats: EnemyProximity | undefined;
  private readonly underThreatBySite = new Map<Entity, boolean>();

  constructor(
    private readonly world: World,
    private readonly ctx: SystemContext,
    private readonly terrain: TerrainGraph,
  ) {}

  /** True for a `WallFoundation` with a living enemy of its owner within the enemy-near radius. */
  underThreat(site: Entity): boolean {
    if (!this.world.has(site, WallFoundation)) return false;
    const memo = this.underThreatBySite.get(site);
    if (memo !== undefined) return memo;
    const owner = ownerOf(this.world, site);
    let threats = this.threats;
    if (threats === undefined) {
      threats = new EnemyProximity(this.world, this.ctx, this.terrain);
      this.threats = threats;
    }
    const near = owner !== undefined && threats.nearAnchored(owner, site);
    this.underThreatBySite.set(site, near);
    return near;
  }
}
