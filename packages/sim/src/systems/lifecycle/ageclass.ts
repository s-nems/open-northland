import { MISSION_BEHAVIOUR, type PersonStage } from '@open-northland/data';
import {
  Age,
  CustomRules,
  childGrowthPct,
  Evicted,
  Health,
  hasMissionBehaviour,
  MissionBehaviour,
  notePlayedJobChange,
  noteSettlerProgress,
  Person,
  Residence,
  STANDARD_RULE_PCT,
} from '../../components/index.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';
import type { System } from '../context.js';
import { parentsByChild, releaseWidowedParentsOf, settleWidowhood } from '../family/widowhood.js';

/** The civilian (`logicdefines.inc` `JOB_TYPE_HUMAN_CIVILIST = 6`): the profession of every person
 *  without a trade, a woman and a child included; a grown boy is one the player re-trades. */
export const CIVILIST_JOB = 6;

/** Whether `jobType` is a man's trade-less shape: the civilian, or none. The assistant drafts these men,
 *  and a woman seeking a husband takes them only after every man with a trade. */
export function isCivilianTrade(jobType: number | null): boolean {
  return jobType === CIVILIST_JOB || jobType === null;
}

/**
 * Original behavior: every human's age counter starts at 0 and gains one per game tick while it is not
 * ageless. A baby turns child once the counter reaches 1441 and a child turns adult at 2881, one stage per
 * tick; a child placed by the map starts at 0 too. No readable rule file carries these numbers.
 */
export const CHILD_AGE_TICKS = 1441;
export const ADULT_AGE_TICKS = 2881;

/**
 * The age a stage line of the standard game (one of the two above) moves to under the host's growing-up
 * match rule, which the original does not have: the line times `growthPct` percent, rounded to the
 * nearest tick, so at 200 a childhood lasts twice as long.
 */
export function stageAgeTicks(line: number, growthPct: number): number {
  return growthPct === STANDARD_RULE_PCT ? line : Math.round((line * growthPct) / STANDARD_RULE_PCT);
}

/** The age counter's ticks per year the original's selection panel shows a growing settler's age in. */
export const TICKS_PER_AGE_YEAR = 270;

/** A settler's life stage, the distinction the original draws over `JobType`: a grown one or its
 *  {@link Age} stage. */
export type AgeClass = 'adult' | PersonStage;

/** The age in ticks `age` stands at once the growth pass of `tick` has run, the reading for a snapshot of
 *  `tick`. An age no pass has counted yet still reads as stored. */
export function ageTicksAt(
  age: { readonly ticks: number; readonly asOf: number | null },
  tick: number,
): number {
  return age.asOf === null ? age.ticks : age.ticks + (tick - age.asOf);
}

/** Count the growth pass of `tick` into `e`'s age and return it. Only the first pass after the age was set
 *  writes the component; every later one is derived from that anchor. */
function countGrowthPass(world: World, e: Entity, tick: number): number {
  const age = world.get(e, Age);
  if (age.asOf !== null) return ageTicksAt(age, tick);
  const counted = world.mut(e, Age);
  counted.ticks += 1;
  counted.asOf = tick;
  return counted.ticks;
}

/** Stop `e`'s age at what it was before the pass of `tick`: an unanchored age no longer advances, and the
 *  pass that finds the ageless bit cleared anchors it again. */
function holdAge(world: World, e: Entity, tick: number): void {
  const age = world.get(e, Age);
  if (age.asOf === null) return;
  const held = world.mut(e, Age);
  held.ticks = ageTicksAt(age, tick - 1);
  held.asOf = null;
}

/**
 * Age each {@link Age}-bearing settler one tick and promote it through the non-working life stages. Only a
 * settler born young carries an `Age`, and reaching adulthood removes it, so this is a no-op for every
 * settler spawned already-adult. Graduates are collected first, so no component is removed mid-query.
 *
 * A pass reads only the settlers {@link GrowthSchedule} names; for any other the pass is a no-op.
 */
export const growthSystem: System = (world, ctx) => {
  const schedule = growthScheduleOf(world);
  const visits = schedule.take(world, ctx.tick);
  const growthPct = childGrowthPct(world);
  const graduated: Entity[] = [];
  for (const e of visits ?? world.query(Age, Person)) {
    // Original behavior: a human with the ageless bit adds nothing to its age.
    if (hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.AGELESS)) {
      holdAge(world, e, ctx.tick);
      continue;
    }
    const ticks = countGrowthPass(world, e, ctx.tick);
    const stage = world.get(e, Age).stage;
    const line = nextStageAge(stage, growthPct);
    if (ticks < line) {
      schedule.wakeAt(e, ctx.tick + (line - ticks));
      continue;
    }
    // The job the person is played as moves on with the stage, its profession staying the civilian's.
    noteSettlerProgress(world, e);
    notePlayedJobChange(world, e);
    if (stage === 'child') {
      graduated.push(e);
      continue;
    }
    world.mut(e, Age).stage = 'child';
    schedule.wakeAt(e, ctx.tick + Math.max(1, stageAgeTicks(ADULT_AGE_TICKS, growthPct) - ticks));
  }
  const parents = graduated.length > 1 ? parentsByChild(world, graduated) : undefined;
  for (const e of graduated) {
    // A child killed earlier this tick still crosses the age line before CleanupSystem reaps it, and a
    // corpse has no birthday to announce.
    if ((world.tryGet(e, Health)?.hitpoints ?? 1) > 0) ctx.events.emit({ kind: 'settlerGrewUp', entity: e });
    world.remove(e, Age);
    // Authored: a grown child moves out instead of counting as a second family against its parents'
    // `homeSize`. The Age removal above also expires a widowed parent's carve-out.
    world.remove(e, Residence);
    world.remove(e, Evicted);
    if (parents === undefined) releaseWidowedParentsOf(world, e);
    else for (const parent of parents.get(e) ?? []) settleWidowhood(world, parent);
  }
  schedule.settle(ctx.tick);
};

/** The `Age.ticks` at which a person at `stage` moves on at the growing-up percent `growthPct`: a baby
 *  to a child, a child to grown. */
function nextStageAge(stage: PersonStage, growthPct: number): number {
  return stageAgeTicks(stage === 'baby' ? CHILD_AGE_TICKS : ADULT_AGE_TICKS, growthPct);
}

/** Moves whenever the match rules do, whose growing-up percent places every stage line. */
function rulesGeneration(world: World): number {
  return world.componentGeneration(CustomRules) + world.componentValueGeneration(CustomRules);
}

/**
 * The growing settlers a pass must read: those whose Age, Person or behaviour mask changed since the last
 * pass, and those reaching a stage line this tick; everyone after a match rule change, which may move the
 * lines. Between those a settler's age class holds and its stored Age needs no write, so the pass would
 * change nothing for it.
 */
class GrowthSchedule {
  private readonly feed: ChangeFeed;
  private readonly due = new Map<number, Entity[]>();
  private readonly dueOf = new Map<Entity, number>();
  /** The tick of the last pass this schedule covers, or null when the next pass reads everyone. */
  private passedTick: number | null = null;
  /** The match rules' generation the schedule's due ticks were placed under. */
  private rules = 0;
  private readonly visits: Entity[] = [];
  private readonly pending = new Set<Entity>();
  private readonly note = (e: Entity): void => {
    this.pending.add(e);
  };

  constructor(world: World) {
    this.feed = world.watchChanges([Age, Person, MissionBehaviour], [Age, MissionBehaviour]);
  }

  /** The settlers the pass of `tick` reads in the {@link Age} query's order, or null for all of them. */
  take(world: World, tick: number): readonly Entity[] | null {
    this.pending.clear();
    this.visits.length = 0;
    const rules = rulesGeneration(world);
    const rulesMoved = rules !== this.rules;
    this.rules = rules;
    if (this.passedTick !== tick - 1 || rulesMoved || (this.feed.pending && this.feed.drain(this.note))) {
      // The pass reads everyone and schedules each afresh.
      this.due.clear();
      this.dueOf.clear();
      return null;
    }
    const bucket = this.due.get(tick);
    if (bucket !== undefined) {
      for (const e of bucket) if (this.dueOf.get(e) === tick) this.pending.add(e);
      this.due.delete(tick);
    }
    for (const e of this.pending) {
      this.dueOf.delete(e);
      if (!world.has(e, Age) || !world.has(e, Person)) this.pending.delete(e);
    }
    if (this.pending.size === 1) this.visits.push(...this.pending);
    else if (this.pending.size > 1) {
      for (const e of world.query(Age, Person)) if (this.pending.has(e)) this.visits.push(e);
    }
    return this.visits;
  }

  wakeAt(e: Entity, tick: number): void {
    this.dueOf.set(e, tick);
    const bucket = this.due.get(tick);
    if (bucket === undefined) this.due.set(tick, [e]);
    else bucket.push(e);
  }

  /** Report a growing settler the next pass would skip although its age class is due or off. */
  verify(world: World): string[] {
    const passed = this.passedTick;
    if (passed === null) return [];
    const written = new Set<Entity>();
    if (this.feed.peek((e) => written.add(e))) return [];
    if (rulesGeneration(world) !== this.rules) return [];
    const growthPct = childGrowthPct(world);
    let stale = 0;
    for (const e of world.query(Age, Person)) {
      if (written.has(e)) continue;
      if (hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.AGELESS)) {
        if (world.get(e, Age).asOf !== null) stale++;
        continue;
      }
      const line = nextStageAge(world.get(e, Age).stage, growthPct);
      const ticks = ageTicksAt(world.get(e, Age), passed + 1);
      const due = this.dueOf.get(e);
      const expected = passed + Math.max(1, line - ticks + 1);
      if (world.get(e, Age).asOf === null || due === undefined || due !== expected) stale++;
    }
    return stale === 0 ? [] : [`growthSchedule: ${stale} children are not scheduled at their next stage`];
  }

  /** Close the pass of `tick`: its own writes are already scheduled, so the feed forgets them. */
  settle(tick: number): void {
    if (this.feed.drain(noop)) {
      this.passedTick = null;
      return;
    }
    this.passedTick = tick;
  }
}

const noop = (): void => {};

const schedules = new WeakMap<World, GrowthSchedule>();

function growthScheduleOf(world: World): GrowthSchedule {
  let schedule = schedules.get(world);
  if (schedule === undefined) {
    const created = new GrowthSchedule(world);
    world.registerCacheVerifier('growthSchedule', () => created.verify(world));
    schedules.set(world, created);
    schedule = created;
  }
  return schedule;
}
