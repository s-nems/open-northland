import { type ContentSet, heroPersonOf, type PersonStage, stagedPersonOf } from '@open-northland/data';
import {
  cellAnchorNode,
  components,
  type Entity,
  type HalfCellNode,
  type SettlerEquipment,
  type Simulation,
  systems,
} from '@open-northland/sim';
import { JOB_IDLE, JOB_SOLDIER } from '../../../catalog/jobs.js';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '../../rules.js';
import { WEAPON_GOOD_SLUG_BY_JOB, type WeaponGoodLookup, weaponEquipmentFor } from '../ids/index.js';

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

/** A `spawnSettler` payload's trade and weapon slot for a soldier holding the weapon good of slug
 *  `weapon` among `goods`; bare-handed when the goods lack it. */
export function armedSoldierFields(
  goods: WeaponGoodLookup,
  weapon: string,
): { jobType: number; equipment?: { weapon: { goodType: number } } } {
  const good = goods.find((g) => g.id === weapon);
  return good === undefined
    ? { jobType: JOB_SOLDIER }
    : { jobType: JOB_SOLDIER, equipment: { weapon: { goodType: good.typeId } } };
}

/** A `spawnSettler` payload's trade beside a civilian's stage and sex and a hero. */
type StagedFields = { jobType: number; stage?: PersonStage; female?: true; hero?: number };

/** The trade, stage, sex and hero a person shown as `job` is spawned with: the civilian at the stage and
 *  sex a woman's or a child's job folds in, the hero profession with the hero a hero's job plays, any
 *  other job itself. */
function stagedFieldsOf(sim: Simulation, job: number): StagedFields {
  const hero = heroPersonOf(sim.content, job);
  if (hero !== undefined) return { jobType: hero.profession, hero: hero.hero };
  const staged = stagedPersonOf(sim.content, job);
  if (staged === undefined) return { jobType: job };
  return {
    jobType: staged.profession,
    ...(staged.stage === undefined ? {} : { stage: staged.stage }),
    ...(staged.female === true ? { female: true } : {}),
  };
}

/** Whether `job` is a soldier class, a job a soldier is played as by the weapon he holds. */
const isArmedClass = (sim: Simulation, job: number): boolean =>
  sim.content.jobs.find((row) => row.typeId === job)?.plays?.armed === true;

/** A `spawnSettler` payload's trade, stage, sex, hero and weapon slot for a person shown as `job`: an
 *  armed class is the soldier holding its weapon good ({@link WEAPON_GOOD_SLUG_BY_JOB}), a woman's or a
 *  child's job the civilian at its stage and sex, a hero's job the hero profession with his hero, any
 *  other job itself. */
export function spawnFieldsOf(
  sim: Simulation,
  job: number,
): StagedFields & { equipment?: { weapon: { goodType: number } } } {
  if (!isArmedClass(sim, job)) return stagedFieldsOf(sim, job);
  const slug = WEAPON_GOOD_SLUG_BY_JOB[job];
  if (slug === undefined) throw new Error(`sandbox spawn: class ${job} names no weapon good`);
  return armedSoldierFields(sim.content.goods, slug);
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

/** Who a sandbox spawn makes: a person of a trade's job, or a {@link soldierWith} soldier. */
export type SandboxPerson = number | SoldierSpawn;

/** `who`'s trade, stage, sex, hero and weapon slot: a soldier's good by its slug in the running content.
 *  A scene's table that names a soldier class by the job he is played as spawns the soldier holding that
 *  class's weapon ({@link WEAPON_GOOD_SLUG_BY_JOB}), one that names a woman's or a child's job the
 *  civilian at that stage and sex, and one that names a hero's job the hero profession with his hero. */
function personSpawn(
  sim: Simulation,
  who: SandboxPerson,
): StagedFields & { weapon?: { goodType: number } | undefined } {
  const weaponSlug =
    typeof who !== 'number'
      ? who.soldierWith
      : isArmedClass(sim, who)
        ? WEAPON_GOOD_SLUG_BY_JOB[who]
        : undefined;
  if (weaponSlug === undefined) {
    if (typeof who !== 'number') throw new Error('sandbox spawn: a soldier names no weapon');
    return { ...stagedFieldsOf(sim, who), weapon: weaponEquipmentFor(who, sim.content.goods)?.weapon };
  }
  const good = sim.content.goods.find((g) => g.id === weaponSlug);
  if (good === undefined) throw new Error(`sandbox spawn: no weapon good ${weaponSlug}`);
  return { jobType: JOB_SOLDIER, weapon: { goodType: good.typeId } };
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
  const { jobType, weapon, stage, female, hero } = personSpawn(sim, who);
  // A soldier holds his weapon beside the other slots, unless the options name the weapon slot.
  const held = weapon === undefined ? undefined : { weapon };
  const equipment: SettlerEquipment | undefined =
    typeof who === 'number' || held === undefined
      ? (opts.equipment ?? held)
      : { ...held, ...opts.equipment, ...(opts.equipment?.weapon === undefined ? held : {}) };
  return {
    jobType,
    ...(stage === undefined ? {} : { stage }),
    ...(female === true ? { female } : {}),
    ...(hero === undefined ? {} : { hero }),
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
 *  soldier holds his weapon; any other trade spawns with no equipment. */
export function spawnSettlerAtNode(
  sim: Simulation,
  who: SandboxPerson,
  node: HalfCellNode,
  owner: number = HUMAN_PLAYER,
  tribe: number = PRIMARY_TRIBE,
): Entity {
  const armed = typeof who !== 'number' || isArmedClass(sim, who);
  const person: ReturnType<typeof personSpawn> = armed ? personSpawn(sim, who) : stagedFieldsOf(sim, who);
  const e = systems.createSettler(
    sim.world,
    sim.content,
    sim.rng,
    {
      jobType: person.jobType,
      ...(person.stage === undefined ? {} : { stage: person.stage }),
      ...(person.female === true ? { female: true } : {}),
      ...(person.hero === undefined ? {} : { hero: person.hero }),
      ...(person.weapon !== undefined ? { equipment: { weapon: person.weapon } } : {}),
      x: node.hx,
      y: node.hy,
      tribe,
      owner,
    },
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
