import type { ContentSet } from '@open-northland/data';
import {
  Age,
  appendDeathRecord,
  Building,
  type Casualty,
  type DeathCause,
  type DeathRecord,
  Equipment,
  FatalBlow,
  Female,
  isValidPlayer,
  JobAssignment,
  NameIdentity,
  ownerOf,
  type PersonKind,
  Position,
  recordCombatLoss,
  recordDeathCause,
  recordKill,
  Settler,
  StashedPerson,
  type StashedPersonState,
  soldierKitKey,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { SystemContext } from '../context.js';
import { isHero, isMonster, isSoldier, isSoldierJob } from '../readviews/index.js';

/** How a reaped person met his end beyond what he carries: starved, or drowned aboard a ship that went
 *  down at sea, sunk by the owner of the unit whose blow emptied its hull, if a blow did. */
export interface DeathCircumstances {
  readonly starved: boolean;
  readonly sinking?: { readonly sunkBy: number | undefined };
}

const NO_KIT = soldierKitKey(undefined, undefined);

function personKind(world: World, ctx: SystemContext, e: Entity): PersonKind {
  const stash = world.tryGet(e, StashedPerson);
  if (stash !== undefined) {
    if (stash.monster !== undefined) return 'monster';
    if (stash.hero !== undefined) return 'hero';
    return isSoldierJob(ctx.content, stash.settler.jobType) ? 'soldier' : 'civilian';
  }
  if (isMonster(world, e)) return 'monster';
  if (isHero(world, e)) return 'hero';
  return isSoldier(world, ctx.content, e) ? 'soldier' : 'civilian';
}

/** Whether the person waiting in an animal body counts as a soldier, for the seat's loss tally. */
export function isStashedSoldier(content: ContentSet, stash: DeepReadonly<StashedPersonState>): boolean {
  if (stash.monster !== undefined) {
    return contentIndex(content).species.get(stash.monster.species)?.fights === true;
  }
  return isSoldierJob(content, stash.settler.jobType);
}

function deathCause(blow: boolean, circumstances: DeathCircumstances): DeathCause {
  if (blow) return 'combat';
  if (circumstances.sinking !== undefined) return 'drowned';
  return circumstances.starved ? 'starvation' : 'other';
}

/**
 * Count person `e`'s death, before anything of him is removed: a blow's kill for its side and loss for his
 * owner, and for his owner's people, monsters left out, the cause and a record in the death log.
 */
export function recordPersonDeath(
  world: World,
  ctx: SystemContext,
  e: Entity,
  circumstances: DeathCircumstances,
): void {
  const owner = ownerOf(world, e);
  const blow = world.tryGet(e, FatalBlow);
  const worn = world.tryGet(e, StashedPerson)?.equipment ?? world.tryGet(e, Equipment);
  const victim: Casualty = {
    kind: personKind(world, ctx, e),
    kit: soldierKitKey(worn?.weapon?.goodType, worn?.armor?.goodType),
  };
  if (blow !== undefined) {
    recordKill(world, blow.player, owner, victim);
    recordCombatLoss(world, owner, victim, blow.player);
  }
  if (owner === undefined || !isValidPlayer(owner) || victim.kind === 'monster') return;
  const cause = deathCause(blow !== undefined, circumstances);
  recordDeathCause(world, owner, cause);
  const killer = blow?.player ?? circumstances.sinking?.sunkBy;
  appendDeathRecord(world, owner, deathRecordOf(world, ctx.tick, e, victim.kind, victim.kit, cause, killer));
}

function deathRecordOf(
  world: World,
  tick: number,
  e: Entity,
  kind: Exclude<PersonKind, 'monster'>,
  kit: number,
  cause: DeathCause,
  killer: number | undefined,
): DeathRecord {
  const stash = world.tryGet(e, StashedPerson);
  const settler = stash?.settler ?? world.get(e, Settler);
  const name = stash?.name ?? world.tryGet(e, NameIdentity);
  const stage = stash?.age?.stage ?? world.tryGet(e, Age)?.stage;
  const workplace = world.tryGet(e, JobAssignment)?.workplace;
  const workplaceType = workplace === undefined ? undefined : world.tryGet(workplace, Building)?.buildingType;
  const pos = world.tryGet(e, Position);
  const female = stash?.female !== undefined || world.has(e, Female);
  return {
    tick,
    settler: e,
    tribe: settler.tribe,
    ...(name !== undefined ? { name: { pool: name.pool, name: name.name } } : {}),
    ...(female ? { female: true as const } : {}),
    ...(stage !== undefined ? { stage } : {}),
    jobType: settler.jobType,
    kind,
    ...(kit !== NO_KIT ? { kit } : {}),
    ...(workplace !== undefined && workplaceType !== undefined ? { workplace, workplaceType } : {}),
    cause,
    ...(pos !== undefined ? { at: nodeOfPosition(pos.x, pos.y) } : {}),
    ...(killer !== undefined ? { killer } : {}),
  };
}
