import { Health, Owner, type SettlerIdentity, Vehicle } from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { isShipVehicle, settlerIdentity, WEAPON_MAIN_TYPE } from '../readviews/index.js';
import { looseSettlerShot } from '../settlers/atomics/effects/combat/index.js';
import { entityNode } from '../spatial/nodes.js';
import { playerSeesEntity } from '../vision/index.js';
import type { CombatIndex } from './combat-index.js';
import { visitDeckArchers } from './deck-archers.js';
import { PICK_CANDIDATES, PICK_SPREAD_NODES, PICK_TIER_RANKS, tierRank } from './engagement.js';
import { isValidTarget } from './targeting.js';
import { attackClipSoundCues, attackClipTiming, type MissileWeapon, missileOf } from './weapons.js';

// Deck fire, a named addition (owner rule): bow soldiers aboard a warship loose arrows from its deck at the
// enemies its owner sees, so a landing fleet is not helpless, yet weaker than the same men ashore.

/** How many map points short of its reach ashore a bow carries from a deck. Owner rule. */
export const DECK_RANGE_PENALTY_POINTS = 2;

/** How many nodes wider than the bowman's own aim a deck shot scatters, so even a veteran lands at most one
 *  arrow in four on a lone man. Owner rule: a rolling deck makes a poor stand. */
export const DECK_SCATTER_NODES = 1;

/** How many times its clip a bowman waits between shots on a deck, as a fraction: half as long again as
 *  ashore. Owner rule: a deck is a slower stand as well as a worse one. */
const DECK_SHOT_INTERVAL_NUMERATOR = 3;
const DECK_SHOT_INTERVAL_DENOMINATOR = 2;

/** Ticks between a deck bowman's shots, for an attack clip of `clipTicks` ashore. */
export function deckShotIntervalTicks(clipTicks: number): number {
  return Math.ceil((clipTicks * DECK_SHOT_INTERVAL_NUMERATOR) / DECK_SHOT_INTERVAL_DENOMINATOR);
}

/** The farthest a bowman on `ship`'s deck shoots, in map points, or 0 when none shoots from it. */
export function deckReachOf(world: World, ctx: SystemContext, ship: Entity): number {
  let reach = 0;
  visitDeckArchers(world, ctx, ship, (_archer, _seat, bow) => {
    reach = Math.max(reach, bow.maxRange - DECK_RANGE_PENALTY_POINTS);
    return false;
  });
  return reach;
}

const NO_TARGETS: readonly { readonly entity: Entity }[] = [];

/** The rank an enemy ship takes ahead of every land archer's {@link tierRank}: it shoots back. */
const SHIP_RANK = 0;

/**
 * Loose this tick's arrows from every warship's deck. Each bowman shoots slower than his own attack clip
 * ashore, staggered by seat, at the best enemy in his deck reach. Walks the seats of the vehicles the combat
 * pass already walks; only a bowman due a shot near an enemy searches for a target.
 */
export function fireFromDecks(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  index: CombatIndex,
  vehicles: readonly Entity[],
): void {
  const volley = new DeckVolley(world, ctx, terrain, index);
  for (let i = 0; i < vehicles.length; i++) {
    const ship = vehicles[i] as Entity;
    volley.fireFrom(ship);
  }
}

/** One tick's deck fire, re-aimed per ship so a seat walk allocates nothing. */
class DeckVolley {
  private ship = 0 as Entity;
  private owner = 0;

  constructor(
    private readonly world: World,
    private readonly ctx: SystemContext,
    private readonly terrain: TerrainGraph,
    private readonly index: CombatIndex,
  ) {}

  fireFrom(ship: Entity): void {
    if ((this.world.tryGet(ship, Health)?.hitpoints ?? 0) <= 0) return;
    const owner = this.world.tryGet(ship, Owner)?.player;
    if (owner === undefined) return;
    this.ship = ship;
    this.owner = owner;
    visitDeckArchers(this.world, this.ctx, ship, this.visit);
  }

  private readonly visit = (archer: Entity, seat: number, bow: MissileWeapon): boolean => {
    const settler = settlerIdentity(this.world, this.ctx.content, archer);
    const clip = attackClipTiming(this.ctx.content, settler);
    const interval = deckShotIntervalTicks(Math.max(1, clip.length));
    const phase = (this.ctx.tick + seat) % interval;
    if (phase === 0) this.shoot(archer, bow);
    this.sound(archer, settler, bow, clip.shotAt, interval, phase);
    return false;
  };

  /**
   * Sound the bowman's attack clip from the ship as if he drew it on deck: each authored cue the same
   * ticks ahead of his shot as it lies ahead of the clip's release, while he has a target in his deck reach.
   * He stands nowhere on the map, so the cue names the ship it comes from.
   */
  private sound(
    archer: Entity,
    settler: SettlerIdentity,
    bow: MissileWeapon,
    shotAt: number,
    interval: number,
    phase: number,
  ): void {
    const cues = attackClipSoundCues(this.ctx.content, settler);
    let aimed: boolean | undefined;
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      if (cue === undefined) continue;
      const lead = shotAt - cue.tick;
      if ((((phase + lead) % interval) + interval) % interval !== 0) continue;
      aimed ??= this.targets(archer, bow).length > 0;
      if (!aimed) return;
      this.ctx.events.emit({
        kind: 'atomicSound',
        entity: archer,
        soundType: cue.soundType,
        from: this.ship,
      });
    }
  }

  /** The best enemies `archer` could shoot with `bow` from the deck now, nearest few of the best rank,
   *  without a draw; empty when none is in his deck reach. */
  private targets(archer: Entity, bow: MissileWeapon): readonly { readonly entity: Entity }[] {
    const { world, ctx, terrain, index, ship, owner } = this;
    const from = entityNode(world, terrain, ship);
    const x = terrain.xOf(from);
    const y = terrain.yOf(from);
    const maxRange = bow.maxRange - DECK_RANGE_PENALTY_POINTS;
    if (maxRange < bow.minRange || !index.othersWithin(owner, x, y, maxRange)) return NO_TARGETS;
    const identity = settlerIdentity(world, this.ctx.content, archer);
    const accept = (t: Entity): boolean =>
      t !== ship &&
      isValidTarget(world, ctx, archer, identity, t) &&
      playerSeesEntity(world, ctx.fog, owner, t);
    const rank = (t: Entity): number => {
      const vehicle = world.tryGet(t, Vehicle);
      const type =
        vehicle === undefined ? undefined : contentIndex(ctx.content).vehicles.get(vehicle.vehicleType);
      return type !== undefined && isShipVehicle(type) ? SHIP_RANK : 1 + tierRank(world, ctx, index, t);
    };
    return index.nearestFewOfBestRank(
      x,
      y,
      bow.minRange,
      maxRange,
      rank,
      // The ship rank ahead of the land ranks; a target of no listed kind lands on the bound and is passed.
      PICK_TIER_RANKS,
      accept,
      PICK_CANDIDATES,
      owner,
      PICK_SPREAD_NODES,
      'hex',
    );
  }

  private shoot(archer: Entity, bow: MissileWeapon): void {
    const { world, ctx, ship } = this;
    const found = this.targets(archer, bow);
    // As a land pick, draw nothing when nothing is in reach: an idle deck leaves the stream alone.
    if (found.length === 0) return;
    const pick = found.length === 1 ? found[0] : found[ctx.rng.int(found.length)];
    if (pick === undefined) return;
    looseSettlerShot(
      world,
      ctx,
      archer,
      ship,
      pick.entity,
      missileOf(bow),
      WEAPON_MAIN_TYPE.BOW,
      DECK_SCATTER_NODES,
    );
  }
}
