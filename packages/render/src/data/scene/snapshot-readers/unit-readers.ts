import {
  isPersonStage,
  MISSION_BEHAVIOUR,
  type PersonJobView,
  type PersonStage,
  type PersonView,
  PLACED_SCALE_FULL_PCT,
} from '@open-northland/data';
import { ONE } from '@open-northland/sim';
import { readNumField, readNumFieldOrNull } from '../../snapshot/index.js';
import type { SpriteState } from '../draw-item.js';

/** The atomic a settler is mid-execution on (`CurrentAtomic.atomicId`, the `setatomic` animation join
 *  key), or `null` when it runs none. */
export function readActingAtomic(components: Readonly<Record<string, unknown>>): number | null {
  return readNumFieldOrNull(components, 'CurrentAtomic', 'atomicId');
}

/** Whole executed ticks, derived at this snapshot's tick; pending clips have not reached the executor. */
export function readAtomicElapsed(
  components: Readonly<Record<string, unknown>>,
  tick: number,
): number | null {
  const startedAt = readNumFieldOrNull(components, 'AtomicClock', 'startedAt');
  return startedAt === null
    ? readNumFieldOrNull(components, 'AtomicClock', 'pendingElapsed')
    : tick - startedAt;
}

/** The running atomic's length in ticks (`CurrentAtomic.duration`), or `null` when not mid-atomic. */
export function readAtomicDuration(components: Readonly<Record<string, unknown>>): number | null {
  return readNumFieldOrNull(components, 'CurrentAtomic', 'duration');
}

/** Whether a critical hit has the unit stunned (the `stunned` atomic effect). */
export function readsStun(components: Readonly<Record<string, unknown>>): boolean {
  return (
    (components.CurrentAtomic as { effect?: { kind?: unknown } } | undefined)?.effect?.kind === 'stunned'
  );
}

/** The ticks of its clip's own clock the running atomic spans (`CurrentAtomic.clipTicks`), or `null` when
 *  it plays its clip tick for tick. */
export function readAtomicClipTicks(components: Readonly<Record<string, unknown>>): number | null {
  return readNumFieldOrNull(components, 'CurrentAtomic', 'clipTicks');
}

/** The clip a body frozen solid was caught in, or `null` for one that is not frozen; a body that ran no
 *  clip holds the first frame of the one it stands in. */
export function readFrozenPose(components: Readonly<Record<string, unknown>>): {
  readonly atomicId?: number;
  readonly elapsed: number;
  readonly duration?: number;
  readonly clipTicks?: number;
} | null {
  const effect = (components.CurrentAtomic as { effect?: { kind?: unknown; pose?: unknown } } | undefined)
    ?.effect;
  if (effect?.kind !== 'frozen') return null;
  const pose = effect.pose as
    | { atomicId?: unknown; elapsed?: unknown; duration?: unknown; clipTicks?: unknown }
    | undefined;
  if (
    typeof pose?.atomicId !== 'number' ||
    typeof pose.elapsed !== 'number' ||
    typeof pose.duration !== 'number'
  )
    return UNPOSED;
  return {
    atomicId: pose.atomicId,
    elapsed: pose.elapsed,
    duration: pose.duration,
    ...(typeof pose.clipTicks === 'number' ? { clipTicks: pose.clipTicks } : {}),
  };
}
const UNPOSED = { elapsed: 0 } as const;

/** The frost points recorded on a body and the tick they were recorded at (`Frost`), or `null`. */
export function readFrost(
  components: Readonly<Record<string, unknown>>,
): { readonly amount: number; readonly tick: number } | null {
  const frost = components.Frost as { amount?: unknown; tick?: unknown } | undefined;
  return typeof frost?.amount === 'number' && typeof frost.tick === 'number'
    ? { amount: frost.amount, tick: frost.tick }
    : null;
}

/**
 * The entity a settler's current atomic acts on (`CurrentAtomic.targetEntity`), or `null` when it runs
 * no atomic or its atomic has no entity target. The id rather than the target's tile, because the
 * target moves and the scene resolves its live position each frame.
 */
export function readAtomicTargetEntity(components: Readonly<Record<string, unknown>>): number | null {
  return readNumFieldOrNull(components, 'CurrentAtomic', 'targetEntity');
}

/**
 * The store a settler's running atomic exchanges goods or gear with by hand, or `null` for any other or
 * no atomic: a carried load, an item put on or taken off at a store, and a unit a trader or a carrier
 * with a hauling cart hands over at the store. A lift at the cart itself is none.
 */
export function readStoreExchangeRef(components: Readonly<Record<string, unknown>>): number | null {
  const a = components.CurrentAtomic as { effect?: unknown } | undefined;
  const effect = a?.effect as { kind?: unknown; store?: unknown; from?: unknown; sink?: unknown } | undefined;
  if (effect === undefined || effect === null) return null;
  switch (effect.kind) {
    case 'pileup':
      return typeof effect.store === 'number' ? effect.store : null;
    case 'pickup':
    case 'equip':
      return typeof effect.from === 'number' ? effect.from : null;
    case 'unequip':
      return typeof effect.sink === 'number' ? effect.sink : null;
    case 'tradeLoad':
    case 'haulLoad':
      return typeof effect.from === 'number' ? effect.from : null;
    case 'tradeUnload':
    case 'haulUnload':
      return typeof effect.store === 'number' ? effect.store : null;
    default:
      return null;
  }
}

export interface CraftPerformance {
  readonly workplace: number;
  readonly elapsed: number;
  readonly duration: number;
}

function craftAtomicOf(
  components: Readonly<Record<string, unknown>>,
): Omit<CraftPerformance, 'elapsed'> | null {
  const a = components.CurrentAtomic as
    | { effect?: { kind?: unknown }; targetEntity?: unknown; duration?: unknown }
    | undefined;
  if (a?.effect?.kind !== 'produce') return null;
  const { targetEntity, duration } = a;
  if (typeof targetEntity !== 'number' || typeof duration !== 'number') return null;
  return { workplace: targetEntity, duration };
}

/** A settler's running craft: the workplace it is inside and the clip clock an in-house program reads,
 *  or `null` when its atomic is anything else. */
export function readCraftPerformance(
  components: Readonly<Record<string, unknown>>,
  tick: number,
): CraftPerformance | null {
  const craft = craftAtomicOf(components);
  if (craft === null) return null;
  const elapsed = readAtomicElapsed(components, tick);
  return elapsed === null ? null : { ...craft, elapsed };
}

function shelfLiftOf(
  components: Readonly<Record<string, unknown>>,
): Omit<CraftPerformance, 'elapsed'> | null {
  const a = components.CurrentAtomic as
    | { effect?: { kind?: unknown; from?: unknown }; duration?: unknown }
    | undefined;
  const effect = a?.effect;
  if (effect?.kind !== 'pickup' && effect?.kind !== 'haulLoad') return null;
  const { from } = effect;
  const duration = a?.duration;
  if (typeof from !== 'number' || typeof duration !== 'number') return null;
  return { workplace: from, duration };
}

/** A settler lifting goods off a store by hand or into its hauling cart (the well pump among them): the
 *  store as the workplace a house program anchors to, and the lift's clip clock, or `null` for any other
 *  atomic. */
export function readShelfPerformance(
  components: Readonly<Record<string, unknown>>,
  tick: number,
): CraftPerformance | null {
  const lift = shelfLiftOf(components);
  if (lift === null) return null;
  const elapsed = readAtomicElapsed(components, tick);
  return elapsed === null ? null : { ...lift, elapsed };
}

/** The workplace a crafting settler performs inside, whatever its clock reads. */
export function readCraftWorkplace(components: Readonly<Record<string, unknown>>): number | null {
  return craftAtomicOf(components)?.workplace ?? null;
}

/** Whether a settler carries the `Engagement` marker (advancing on or fighting an enemy). Presence is
 *  the whole signal; the marker's `repathAt` field stays sim-internal. */
export function readEngaged(components: Readonly<Record<string, unknown>>): boolean {
  return 'Engagement' in components;
}

/**
 * A sprite's coarse state. `acting` wins over `moving`: a settler that began an atomic has stopped to
 * act even if a stale path lingers. "In transit" is wider than a live `PathFollow` - a unit re-issuing
 * its route drops that component for a tick while it still holds a `MoveGoal` or a queued
 * `PathRequest`, and reading the gap as `idle` drops the walk to the standing pose once per tile. A
 * *failed* `PathRequest` is the opposite case: the goal is unreachable, so the unit stays `idle`.
 */
export function readSpriteState(components: Readonly<Record<string, unknown>>): SpriteState {
  if (readActingAtomic(components) !== null) return 'acting';
  if ('PathFollow' in components) return 'moving';
  const req = components.PathRequest as { failed?: unknown } | undefined;
  if (req !== undefined) return req.failed === true ? 'idle' : 'moving';
  if ('MoveGoal' in components) return 'moving';
  return 'idle';
}

/**
 * What a settler is hauling (`Carrying.goodType`), or `null` when it carries nothing. A present but
 * malformed component still reads as carrying, with no `goodType` - the generic loaded look.
 */
export function readCarrying(components: Readonly<Record<string, unknown>>): { goodType?: number } | null {
  const c = components.Carrying as { goodType?: unknown } | undefined;
  if (c === undefined) return null;
  return typeof c.goodType === 'number' ? { goodType: c.goodType } : {};
}

/** A settler's `Settler.jobType`, its trade, or `undefined` for a jobless settler. */
export function readJobType(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Settler', 'jobType');
}

/** The job a settler's trade is at its stage and sex and as its hero (a woman's, a girl's, a boy's or a
 *  baby's for the civilian, a hero's his hero's, a monster's its species'), as the app folds it from
 *  content: what a head-count keys by; null for a species the content does not play. A caller may hand a
 *  view it reuses, so the resolver keeps no hold of it. */
export type PersonJobOf = (who: PersonJobView) => number | null;

/** The job a settler is played as, as the app folds it from content: {@link PersonJobOf}'s job, a soldier's
 *  the class of the weapon he wields. What a look, a palette, an arrow and a wielder's sounds key by; null
 *  for a job the content does not play. A caller may hand a view it reuses, so the resolver keeps no hold
 *  of it. */
export type PlayedJobOf = (who: PersonView) => number | null;

/** A settler's stage before grown (`Age.stage`), or undefined for a grown one. */
export function readStage(components: Readonly<Record<string, unknown>>): PersonStage | undefined {
  const stage = (components.Age as { stage?: unknown } | undefined)?.stage;
  return isPersonStage(stage) ? stage : undefined;
}

/** A settler's hero (`Hero.hero`), or undefined for anyone but a hero. */
export function readHero(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Hero', 'hero');
}

/** A monster's species (`Monster.species`), or undefined for anyone but a monster. */
export function readSpecies(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Monster', 'species');
}

/** The view {@link readPersonView} hands out, filled again per settler so a pass over the scene allocates
 *  none. */
const personView: {
  jobType: number | null;
  stage: PersonStage | undefined;
  female: boolean;
  hero: number | undefined;
  species: number | undefined;
} = { jobType: 0, stage: undefined, female: false, hero: undefined, species: undefined };

/** A settler's trade with its stage, sex and hero, or a monster's species, the view a {@link PersonJobOf}
 *  folds: a shared view filled again per call, so a caller reads it before the next. Undefined for a
 *  jobless settler. */
export function readPersonView(components: Readonly<Record<string, unknown>>): PersonJobView | undefined {
  const jobType = readJobType(components);
  const species = readSpecies(components);
  if (jobType === undefined && species === undefined) return undefined;
  personView.jobType = jobType ?? null;
  personView.stage = readStage(components);
  personView.female = 'Female' in components;
  personView.hero = readHero(components);
  personView.species = species;
  return personView;
}

/** The view {@link readPlayedJob} hands the resolver, filled again per settler so a scene build allocates
 *  none. */
const playedView: {
  tribe: number;
  jobType: number | null;
  weaponTypeId: number | undefined;
  weaponGood: number | undefined;
  stage: PersonStage | undefined;
  female: boolean;
  hero: number | undefined;
  species: number | undefined;
} = {
  tribe: 0,
  jobType: 0,
  weaponTypeId: undefined,
  weaponGood: undefined,
  stage: undefined,
  female: false,
  hero: undefined,
  species: undefined,
};

/** A settler's tribe, trade, worn weapon (the `Weapon` row, else the good in its weapon slot), stage, sex
 *  and hero, or a monster's species, the view a {@link PlayedJobOf} folds: a shared view filled again per
 *  call, so a caller reads it before the next. Undefined for a jobless or tribeless settler. */
function readPlayedView(components: Readonly<Record<string, unknown>>): PersonView | undefined {
  const jobType = readJobType(components);
  const species = readSpecies(components);
  const tribe = readSettlerTribe(components);
  if ((jobType === undefined && species === undefined) || tribe === undefined) return undefined;
  const weaponTypeId = readNumField(components, 'Weapon', 'weaponTypeId');
  playedView.tribe = tribe;
  playedView.jobType = jobType ?? null;
  playedView.species = species;
  playedView.weaponTypeId = weaponTypeId;
  playedView.weaponGood =
    weaponTypeId === undefined ? (readEquipmentWeaponGood(components) ?? undefined) : undefined;
  playedView.stage = readStage(components);
  playedView.female = 'Female' in components;
  playedView.hero = readHero(components);
  return playedView;
}

/** The job a settler is played as through `playedJobOf`, the per-character look key; without one, the
 *  trade itself. */
export function readPlayedJob(
  components: Readonly<Record<string, unknown>>,
  playedJobOf: PlayedJobOf | undefined,
): number | undefined {
  if (playedJobOf === undefined) return readJobType(components);
  const who = readPlayedView(components);
  return who === undefined ? undefined : (playedJobOf(who) ?? undefined);
}

/** A settler's `Settler.tribe`: its civilization's look table, or the species key for a wildlife entity. */
export function readSettlerTribe(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Settler', 'tribe');
}

/**
 * The good in a settler's `Equipment.weapon` slot. Tri-state: `undefined` when it carries no
 * `Equipment` at all (the `jobType` look stands), `null` when the slot is empty or malformed (a warrior
 * job then draws bare-handed), else the worn weapon's good id.
 */
export function readEquipmentWeaponGood(
  components: Readonly<Record<string, unknown>>,
): number | null | undefined {
  return readEquipSlotGood(components, 'weapon');
}

/** Whether a settler wears a live pair of boots: a boots slot whose wear, the walk under way's when one
 *  is, has not reached ONE. */
export function readWearsLiveBoots(components: Readonly<Record<string, unknown>>): boolean {
  const equipment = components.Equipment;
  if (typeof equipment !== 'object' || equipment === null) return false;
  const boots = (equipment as { boots?: unknown }).boots;
  if (typeof boots !== 'object' || boots === null) return false;
  const degree =
    readNumField(components, 'PathFollow', 'bootsDegree') ?? (boots as { degreeOfUse?: unknown }).degreeOfUse;
  return typeof degree === 'number' && degree < ONE;
}

/** Whether a settler carries a live unit of one of `goods` in its misc row: a slot whose wear has not
 *  reached ONE, the sim's rule for a carried effect. */
export function readCarriesLiveGood(
  components: Readonly<Record<string, unknown>>,
  goods: ReadonlySet<number>,
): boolean {
  const misc = readEquipmentMisc(components);
  if (misc === undefined) return false;
  for (const slot of misc) {
    if (typeof slot?.goodType !== 'number' || !goods.has(slot.goodType)) continue;
    if (typeof slot.degreeOfUse === 'number' && slot.degreeOfUse < ONE) return true;
  }
  return false;
}

/** {@link readEquipmentWeaponGood}'s twin for the `Equipment.armor` slot, same tri-state. */
export function readEquipmentArmorGood(
  components: Readonly<Record<string, unknown>>,
): number | null | undefined {
  return readEquipSlotGood(components, 'armor');
}

/** The shared tri-state slot read behind the two readers above. */
function readEquipSlotGood(
  components: Readonly<Record<string, unknown>>,
  slot: 'weapon' | 'armor',
): number | null | undefined {
  const eq = components.Equipment as
    | Partial<Record<'weapon' | 'armor', { goodType?: unknown } | null>>
    | undefined;
  if (eq === undefined) return undefined;
  const goodType = eq[slot]?.goodType;
  return typeof goodType === 'number' ? goodType : null;
}

/** A settler's `Equipment.misc` slots (drinks and amulets), empty ones `null`, or undefined when it
 *  carries no equipment. */
export function readEquipmentMisc(
  components: Readonly<Record<string, unknown>>,
): readonly ({ readonly goodType?: unknown; readonly degreeOfUse?: unknown } | null)[] | undefined {
  const misc = (components.Equipment as { misc?: unknown } | undefined)?.misc;
  return Array.isArray(misc) ? misc : undefined;
}

/** Whether a human's mission behaviour mask asks for the hero glow. */
export function readBehaviourGlow(components: Readonly<Record<string, unknown>>): boolean {
  const flags = readNumField(components, 'MissionBehaviour', 'flags') ?? 0;
  return (flags & MISSION_BEHAVIOUR.GLOWS) !== 0;
}

/** Whether a human's mission behaviour mask makes it a ghost, drawn half transparent. */
export function readBehaviourGhost(components: Readonly<Record<string, unknown>>): boolean {
  const flags = readNumField(components, 'MissionBehaviour', 'flags') ?? 0;
  return (flags & MISSION_BEHAVIOUR.GHOST) !== 0;
}

/** The factor a unit draws at about its feet (`VisualScale.pct` / 100), or undefined at full size. */
export function readVisualScale(components: Readonly<Record<string, unknown>>): number | undefined {
  const pct = readNumField(components, 'VisualScale', 'pct');
  return pct === undefined || pct === PLACED_SCALE_FULL_PCT ? undefined : pct / PLACED_SCALE_FULL_PCT;
}

/** Whether a human's mission behaviour mask carries the scripted import marker. */
export function readBehaviourImported(components: Readonly<Record<string, unknown>>): boolean {
  const flags = readNumField(components, 'MissionBehaviour', 'flags') ?? 0;
  return (flags & MISSION_BEHAVIOUR.IMPORTED) !== 0;
}

/** The map-authored palette recipes laid over a settler (`ScriptedLook.recipes`), or undefined. */
export function readScriptedLook(
  components: Readonly<Record<string, unknown>>,
): readonly string[] | undefined {
  const look = components.ScriptedLook as { recipes?: unknown } | undefined;
  const recipes = look?.recipes;
  if (!Array.isArray(recipes) || recipes.length === 0) return undefined;
  return recipes.every((r) => typeof r === 'string') ? (recipes as readonly string[]) : undefined;
}

/** The owning player slot (`Owner.player`), the team-colour key, or `undefined` for an unowned settler
 *  (wildlife, a neutral fixture) that draws in the base palette. */
export function readOwnerPlayer(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Owner', 'player');
}
