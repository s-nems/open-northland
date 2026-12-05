import { type ContentSet, isFoldedJob, type PersonStage, playedJob } from '@open-northland/data';
import {
  cellAnchorNode,
  components,
  type Entity,
  type HalfCellNode,
  type SettlerEquipment,
  type Simulation,
  systems,
} from '@open-northland/sim';
import { JOB_CIVILIST, JOB_IDLE, JOB_SOLDIER } from '../../../catalog/jobs.js';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '../../rules.js';
import type { WeaponGoodLookup } from '../ids/index.js';

interface SandboxSettlerOptions {
  readonly hitpoints?: number;
  readonly weaponTypeId?: number;
  readonly equipment?: SettlerEquipment;
  readonly tribe?: number;
}

/** A soldier holding the weapon good of slug `weapon`, as a spawn makes him: the soldier's trade with
 *  the good in his hands, played as the class it arms. */
export interface SoldierSpawn {
  readonly soldierWith: string;
}

/** The {@link SoldierSpawn} of a soldier holding `weapon`, a weapon good's slug. */
export function soldierWith(weapon: string): SoldierSpawn {
  return { soldierWith: weapon };
}

/** A soldier holding each weapon good that plays him as an armed class, by the good's slug. */
export const ARMED = {
  woodenSpear: soldierWith('spear_wooden'),
  ironSpear: soldierWith('spear_iron'),
  shortSword: soldierWith('sword_short'),
  longSword: soldierWith('sword_long'),
  shortBow: soldierWith('bow_short'),
  longBow: soldierWith('bow_long'),
} as const satisfies Readonly<Record<string, SoldierSpawn>>;

/** The civilian at a stage of life before grown, or a woman: a person of no trade besides a grown man. */
export interface CivilianSpawn {
  readonly civilian: { readonly stage?: PersonStage; readonly female?: true };
}

/** The civilians a scene names besides a grown man ({@link JOB_CIVILIST}). */
export const CIVILIAN = {
  woman: { civilian: { female: true } },
  girl: { civilian: { stage: 'child', female: true } },
  boy: { civilian: { stage: 'child' } },
  babyGirl: { civilian: { stage: 'baby', female: true } },
  babyBoy: { civilian: { stage: 'baby' } },
} as const satisfies Readonly<Record<string, CivilianSpawn>>;

/** Who a sandbox spawn makes, as the sim stores a person: a profession, grown, male and bare-handed; a
 *  {@link soldierWith} soldier; or a {@link CIVILIAN} at a stage or of a sex. */
export type SandboxPerson = number | SoldierSpawn | CivilianSpawn;

/** The weapon slot of a soldier holding the weapon good of slug `weapon` among `goods`; undefined when the
 *  goods lack it. Slugs, not ids: the sandbox carries the weapon goods at 137-142 while real content keeps
 *  the `goodtypes.ini` 37-42. */
export function heldWeapon(
  goods: WeaponGoodLookup,
  weapon: string,
): { readonly weapon: { readonly goodType: number } } | undefined {
  const good = goods.find((g) => g.id === weapon);
  return good === undefined ? undefined : { weapon: { goodType: good.typeId } };
}

/** A `spawnSettler` payload's trade and weapon slot for a soldier holding the weapon good of slug
 *  `weapon` among `goods`; bare-handed when the goods lack it. */
export function armedSoldierFields(
  goods: WeaponGoodLookup,
  weapon: string,
): { jobType: number; equipment?: { readonly weapon: { readonly goodType: number } } } {
  const held = heldWeapon(goods, weapon);
  return held === undefined ? { jobType: JOB_SOLDIER } : { jobType: JOB_SOLDIER, equipment: held };
}

/** A `spawnSettler` payload's trade, stage, sex and weapon slot. */
interface PersonFields {
  readonly jobType: number;
  readonly stage?: PersonStage;
  readonly female?: true;
  readonly equipment?: { readonly weapon: { readonly goodType: number } };
}

/** The `spawnSettler` payload's trade, stage, sex and weapon slot of `who`. A soldier's good resolves by
 *  its slug in the running content; a job a person is only played as (a weapon class, a stage's or a
 *  woman's) is refused, since no person holds it. */
export function spawnFieldsOf(content: ContentSet, who: SandboxPerson): PersonFields {
  if (typeof who === 'number') {
    if (isFoldedJob(content, who)) throw new Error(`sandbox spawn: job ${who} is played, never held`);
    return { jobType: who };
  }
  if ('civilian' in who) return { jobType: JOB_CIVILIST, ...who.civilian };
  const held = heldWeapon(content.goods, who.soldierWith);
  if (held === undefined) throw new Error(`sandbox spawn: no weapon good ${who.soldierWith}`);
  return { jobType: JOB_SOLDIER, equipment: held };
}

/** The job a person of `tribe` spawned as `who` is played as: a scene's check compares a settler's played
 *  job with it to ask whether he still is who it made. */
export function playedJobAs(content: ContentSet, tribe: number, who: SandboxPerson): number | null {
  const fields = spawnFieldsOf(content, who);
  return playedJob(content, {
    tribe,
    jobType: fields.jobType,
    weaponGood: fields.equipment?.weapon.goodType,
    stage: fields.stage,
    female: fields.female === true,
  });
}

/** Whether settler `e` is played as `who` of his own tribe. */
export function isPlayedAs(sim: Simulation, e: Entity, who: SandboxPerson): boolean {
  const tribe = sim.world.tryGet(e, components.Settler)?.tribe;
  return (
    tribe !== undefined &&
    systems.playedJobOf(sim.world, sim.content, e) === playedJobAs(sim.content, tribe, who)
  );
}

/** A `spawnSettler` payload's tribe, profession and species for a monster of the species of slug
 *  `species`: its species' tribe and no profession. */
export function monsterFields(
  content: Pick<ContentSet, 'species'>,
  species: string,
): { tribe: number; species: number } {
  const row = content.species.find((each) => each.id === species);
  if (row === undefined) throw new Error(`sandbox spawn: no species "${species}"`);
  return { tribe: row.tribe, species: row.typeId };
}

/** A copy of the weapon slot `e` holds, null for none: a scene that dresses a soldier anew keeps the
 *  weapon that plays him as his class. */
export function keptWeapon(sim: Simulation, e: Entity): components.EquipmentSlot | null {
  const weapon = sim.world.tryGet(e, components.Equipment)?.weapon;
  return weapon === null || weapon === undefined ? null : { ...weapon };
}

function sandboxSettlerSpec(
  sim: Simulation,
  who: SandboxPerson,
  x: number,
  y: number,
  owner: number,
  opts: SandboxSettlerOptions,
) {
  const node = cellAnchorNode(x, y);
  const { equipment: held, ...person } = spawnFieldsOf(sim.content, who);
  // A soldier holds his weapon beside the other slots, unless the options name the weapon slot.
  const equipment: SettlerEquipment | undefined =
    held === undefined
      ? opts.equipment
      : { ...held, ...opts.equipment, ...(opts.equipment?.weapon === undefined ? held : {}) };
  return {
    ...person,
    x: node.hx,
    y: node.hy,
    tribe: opts.tribe ?? PRIMARY_TRIBE,
    owner,
    ...(opts.hitpoints !== undefined ? { hitpoints: opts.hitpoints } : {}),
    ...(opts.weaponTypeId !== undefined ? { weaponTypeId: opts.weaponTypeId } : {}),
    ...(equipment !== undefined ? { equipment } : {}),
  };
}

/** Spawn `who` via the `spawnSettler` command. */
export function spawnSandboxSettler(
  sim: Simulation,
  who: SandboxPerson,
  x: number,
  y: number,
  owner: number = HUMAN_PLAYER,
  opts: SandboxSettlerOptions = {},
): void {
  sim.enqueueSetup({ kind: 'spawnSettler', ...sandboxSettlerSpec(sim, who, x, y, owner, opts) });
}

/**
 * {@link spawnSandboxSettler} created at once (scene setup, pre-tick-0) and returned, so a scene can layer
 * authored state such as a stance on it. Without the command handler it gets no stance anchor.
 */
export function spawnSandboxSettlerDirect(
  sim: Simulation,
  who: SandboxPerson,
  x: number,
  y: number,
  owner: number = HUMAN_PLAYER,
  opts: SandboxSettlerOptions = {},
): Entity {
  const spec = sandboxSettlerSpec(sim, who, x, y, owner, opts);
  const e = systems.createSettler(sim.world, sim.content, sim.rng, spec, sim.names);
  if (e === null) throw new Error(`spawnSandboxSettlerDirect: unknown settler job ${spec.jobType}`);
  return e;
}

/**
 * Spawn `who` directly (scene setup, pre-tick-0) and return it, so a scene can address the entity in
 * orders and layer authored state on it.
 */
export function spawnSettlerDirect(
  sim: Simulation,
  who: SandboxPerson,
  x: number,
  y: number,
  owner: number = HUMAN_PLAYER,
  tribe: number = PRIMARY_TRIBE,
): Entity {
  return spawnSettlerAtNode(sim, who, cellAnchorNode(x, y), owner, tribe);
}

/** {@link spawnSettlerDirect} on a half-cell node, for a scene that places between tile centres. A
 *  soldier holds his weapon; anyone else spawns with no equipment. */
export function spawnSettlerAtNode(
  sim: Simulation,
  who: SandboxPerson,
  node: HalfCellNode,
  owner: number = HUMAN_PLAYER,
  tribe: number = PRIMARY_TRIBE,
): Entity {
  const person = spawnFieldsOf(sim.content, who);
  const e = systems.createSettler(
    sim.world,
    sim.content,
    sim.rng,
    { ...person, x: node.hx, y: node.hy, tribe, owner },
    sim.names,
  );
  if (e === null) throw new Error(`spawnSettlerAtNode: unknown settler job ${person.jobType}`);
  return e;
}

/**
 * Spawn an unemployed settler directly (scene setup, pre-tick-0) and return it. It does no work until an
 * `assignWorker` order employs it.
 */
export function spawnIdleSettler(
  sim: Simulation,
  x: number,
  y: number,
  owner: number = HUMAN_PLAYER,
): Entity {
  return spawnSettlerDirect(sim, JOB_IDLE, x, y, owner);
}
