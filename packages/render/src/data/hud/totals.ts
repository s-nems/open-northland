import type { PersonStage } from '@open-northland/data';
import {
  type EntitySnapshot,
  type Fixed,
  firstDifference,
  type HalfCellNode,
  heapReach,
  IDLE_JOB,
  indexesOf,
  nodeOfPosition,
  type SnapshotIndexSpec,
  type WorldSnapshot,
} from '@open-northland/sim';
import { readHero, readSpecies, readStage } from '../scene/snapshot-readers/unit-readers.js';
import { readNumField, readPlacedPosition } from '../snapshot/index.js';

import { adjustInventory, inventoryAmounts, ownedInventoryOf } from './inventory.js';

type Components = Readonly<Record<string, unknown>>;
type AmountPairs = readonly (readonly [number, number])[];

interface JobTally {
  count: number;
  female: number;
}

/** What a head-count keys by besides the job: a stage before grown, or a grown person's. */
export type TallyStage = PersonStage | typeof GROWN;
const GROWN = 'grown';

/** Head-counts by job, then by stage; a job or stage nobody holds is absent. */
type JobTallies = Map<number, Map<TallyStage, JobTally>>;

/** Head-counts of heroes by job, then by hero (`Hero.hero`); a job or hero nobody is is absent. */
type HeroTallies = Map<number, Map<number, JobTally>>;

/** Head-counts of monsters by species (`Monster.species`); a species nobody is is absent. */
type SpeciesTallies = Map<number, JobTally>;

interface Anchor {
  readonly node: HalfCellNode;
  count: number;
}

/** One player's people, kept per change by {@link HUD_PEOPLE}; a player with nobody is absent. */
interface People {
  population: number;
  /** Everyone but the heroes and the monsters. */
  readonly jobs: JobTallies;
  readonly heroes: HeroTallies;
  readonly species: SpeciesTallies;
}

/** One player's reach over the ground heaps, kept per change by {@link HUD_REACH}. */
interface Reach {
  /** The half-cell nodes of the player's signposts and buildings, by {@link nodeKey}, with how many
   *  stand on each. */
  readonly anchors: Map<string, Anchor>;
  /** Units by good in the ground heaps within `inReach`; a zero total is absent. */
  readonly heapStock: Map<number, number>;
  /** The reach over `anchors`, null with none. */
  inReach: ((node: HalfCellNode) => boolean) | null;
  /** The anchors changed after `inReach` and `heapStock` were derived. Heap changes skip the player
   *  until a read derives both again, so a burst of placements costs one pass over the heaps. */
  reachStale: boolean;
}

interface GroundHeap {
  readonly node: HalfCellNode;
  readonly amounts: AmountPairs;
}

interface HudReach {
  readonly players: Map<number, Reach>;
  /** Every ownerless positioned stockpile, by entity id. */
  readonly heaps: Map<number, GroundHeap>;
}

/** The figures {@link hudTotalsOf} hands out, read-only. */
export interface PlayerHudTotals {
  readonly population: number;
  /** Head-counts by trade, then by stage: a woman's or a child's job is its trade's, at its stage and
   *  with its sex counted in `female`. A hero is counted in `heroes` instead, a monster in `species`. */
  readonly jobs: ReadonlyMap<number, ReadonlyMap<TallyStage, Readonly<JobTally>>>;
  /** The heroes' head-counts by trade, then by hero, a heroine counted in `female`. */
  readonly heroes: ReadonlyMap<number, ReadonlyMap<number, Readonly<JobTally>>>;
  /** The monsters' head-counts by species. */
  readonly species: ReadonlyMap<number, Readonly<JobTally>>;
  /** Units by good in the player's own piles, upgrade stashes and hands; a zero total is absent. */
  readonly owned: ReadonlyMap<number, number>;
  readonly heapStock: ReadonlyMap<number, number>;
}

const ADD = 1;
const SUBTRACT = -1;
type Sign = typeof ADD | typeof SUBTRACT;

/** The components each part of the reach reads; a replacement that keeps all of a part's objects
 *  leaves that part alone, since an unchanged component keeps its clone. */
const ANCHOR_READS = ['Owner', 'Position', 'Signpost', 'Building'] as const;
const HEAP_READS = ['Owner', 'Stockpile', 'Position'] as const;

function sameReads(was: Components, is: Components, names: readonly string[]): boolean {
  for (const name of names) {
    if (was[name] !== is[name]) return false;
  }
  return true;
}

function ownerOf(components: Components): number | undefined {
  return readNumField(components, 'Owner', 'player');
}

/** A person's job (`Settler.jobType`), or `IDLE_JOB` when it has none. A job id of 0 is valid, so idle
 *  is detected by type, never by a falsy test. */
function jobTypeOf(components: Components): number {
  return readNumField(components, 'Settler', 'jobType') ?? IDLE_JOB;
}

/**
 * The half-cell node under an entity's `Position`, or null for one that stands nowhere. The cast is
 * the one place `render` names the snapshot's positions as fixed-point: `PositionValue` redeclares
 * the shape as plain numbers so this package does not reach into sim internals, and the sim writes
 * nothing but `Fixed` into it.
 */
function nodeOf(components: Components): HalfCellNode | null {
  const p = readPlacedPosition(components);
  return p === null ? null : nodeOfPosition(p.x as Fixed, p.y as Fixed);
}

function nodeKey(node: HalfCellNode): string {
  return `${node.hx}:${node.hy}`;
}

/** Add `sign` to the tally of `jobType` and `key` in `tallies`, and drop it once nobody is left in it. */
function countIn<Key>(
  tallies: Map<number, Map<Key, JobTally>>,
  jobType: number,
  key: Key,
  female: boolean,
  sign: Sign,
): void {
  let byKey = tallies.get(jobType);
  if (byKey === undefined) {
    byKey = new Map();
    tallies.set(jobType, byKey);
  }
  countTally(byKey, key, female, sign);
  if (byKey.size === 0) tallies.delete(jobType);
}

/** Add `sign` to the tally of `key` in `tallies`, and drop it once nobody is left in it. */
function countTally<Key>(tallies: Map<Key, JobTally>, key: Key, female: boolean, sign: Sign): void {
  let tally = tallies.get(key);
  if (tally === undefined) {
    tally = { count: 0, female: 0 };
    tallies.set(key, tally);
  }
  tally.count += sign;
  if (female) tally.female += sign;
  if (tally.count === 0) tallies.delete(key);
}

/** The `Person` marker is the sim's own population query key, so wildlife and a claimed animal are
 *  left out the same way. */
function countPerson(people: Map<number, People>, components: Components, sign: Sign): void {
  const player = ownerOf(components);
  if (player === undefined || !('Person' in components)) return;
  let totals = people.get(player);
  if (totals === undefined) {
    totals = { population: 0, jobs: new Map(), heroes: new Map(), species: new Map() };
    people.set(player, totals);
  }
  totals.population += sign;
  const jobType = jobTypeOf(components);
  const female = 'Female' in components;
  const hero = readHero(components);
  const species = readSpecies(components);
  if (species !== undefined) countTally(totals.species, species, female, sign);
  else if (hero === undefined) countIn(totals.jobs, jobType, readStage(components) ?? GROWN, female, sign);
  else countIn(totals.heroes, jobType, hero, female, sign);
  if (totals.population === 0) people.delete(player);
}

/** A person counts by owner, job, stage, sex and hero, so a `Settler` rewrite that keeps the job (a need
 *  bar moving) and an `Age` rewrite that keeps the stage leave the tallies alone. */
function samePerson(was: Components, is: Components): boolean {
  return (
    was.Owner === is.Owner &&
    was.Person === is.Person &&
    was.Female === is.Female &&
    (was.Settler === is.Settler || jobTypeOf(was) === jobTypeOf(is)) &&
    (was.Age === is.Age || readStage(was) === readStage(is)) &&
    (was.Hero === is.Hero || readHero(was) === readHero(is)) &&
    (was.Monster === is.Monster || readSpecies(was) === readSpecies(is))
  );
}

/** Every player's population and job tallies. */
const HUD_PEOPLE: SnapshotIndexSpec<Map<number, People>> = {
  name: 'HUD people',
  reads: { values: ['Owner', 'Settler', 'Age', 'Hero', 'Monster'], presence: ['Person', 'Female'] },
  empty: () => new Map(),
  add: (people, entity) => countPerson(people, entity.components, ADD),
  remove: (people, entity) => countPerson(people, entity.components, SUBTRACT),
  replace: (people, previous, next) => {
    if (samePerson(previous.components, next.components)) return;
    countPerson(people, previous.components, SUBTRACT);
    countPerson(people, next.components, ADD);
  },
};

function playerReach(state: HudReach, player: number): Reach {
  let reach = state.players.get(player);
  if (reach === undefined) {
    reach = { anchors: new Map(), heapStock: new Map(), inReach: null, reachStale: false };
    state.players.set(player, reach);
  }
  return reach;
}

interface AnchorAt {
  readonly player: number;
  readonly node: HalfCellNode;
  readonly key: string;
}

/** An owned signpost's or building's node: what the player's heap reach is drawn around. */
function anchorOf(components: Components): AnchorAt | null {
  const player = ownerOf(components);
  if (player === undefined || !('Signpost' in components || 'Building' in components)) return null;
  const node = nodeOf(components);
  return node === null ? null : { player, node, key: nodeKey(node) };
}

/** Only a node gained or lost stales the reach; a second anchor on a held node changes nothing. */
function countAnchor(state: HudReach, anchor: AnchorAt, sign: Sign): void {
  const reach = playerReach(state, anchor.player);
  const held = reach.anchors.get(anchor.key);
  if (sign === ADD) {
    if (held !== undefined) held.count++;
    else {
      reach.anchors.set(anchor.key, { node: anchor.node, count: 1 });
      reach.reachStale = true;
    }
  } else if (held !== undefined) {
    held.count--;
    if (held.count === 0) {
      reach.anchors.delete(anchor.key);
      reach.reachStale = true;
    }
  }
}

/** A heap on the ground belongs to nobody; the players whose anchors reach it count it. */
function heapOf(components: Components): GroundHeap | null {
  if (ownerOf(components) !== undefined || !('Stockpile' in components)) return null;
  const node = nodeOf(components);
  return node === null ? null : { node, amounts: inventoryAmounts(components) };
}

function countHeap(state: HudReach, heap: GroundHeap, sign: Sign): void {
  for (const reach of state.players.values()) {
    if (reach.reachStale || reach.inReach === null || !reach.inReach(heap.node)) continue;
    adjustInventory(reach.heapStock, heap.amounts, sign);
  }
}

function addHeap(state: HudReach, id: number, components: Components): void {
  const heap = heapOf(components);
  if (heap === null) return;
  state.heaps.set(id, heap);
  countHeap(state, heap, ADD);
}

function removeHeap(state: HudReach, id: number): void {
  const heap = state.heaps.get(id);
  if (heap === undefined) return;
  state.heaps.delete(id);
  countHeap(state, heap, SUBTRACT);
}

/** Whether an entity may anchor a reach or lie as a heap: a walking settler never does. */
function anchorOrHeap(components: Components): boolean {
  return 'Signpost' in components || 'Building' in components || 'Stockpile' in components;
}

function countReach(state: HudReach, entity: EntitySnapshot, sign: Sign): void {
  const anchor = anchorOf(entity.components);
  if (anchor !== null) countAnchor(state, anchor, sign);
  if (sign === ADD) addHeap(state, entity.id, entity.components);
  else removeHeap(state, entity.id);
}

/** Every player's anchors and the ground heaps their reach covers. Neither moves while it holds the role,
 *  so a `Position` write is read only as one gained or lost: a building and a stockpile never move (a moved
 *  pile is a new entity), and a relocated signpost re-adds its `Signpost`, whose write places it again.
 *  A walker's step costs the index nothing. */
const HUD_REACH: SnapshotIndexSpec<HudReach> = {
  name: 'HUD reach',
  reads: { values: ['Owner', 'Stockpile', 'Signpost'], presence: ['Building', 'Position'] },
  empty: () => ({ players: new Map(), heaps: new Map() }),
  add: (state, entity) => countReach(state, entity, ADD),
  remove: (state, entity) => countReach(state, entity, SUBTRACT),
  replace: (state, previous, next) => {
    const was = previous.components;
    const is = next.components;
    if (!anchorOrHeap(was) && !anchorOrHeap(is)) return;
    if (!sameReads(was, is, ANCHOR_READS)) {
      const before = anchorOf(was);
      const after = anchorOf(is);
      if (before?.player !== after?.player || before?.key !== after?.key) {
        if (before !== null) countAnchor(state, before, SUBTRACT);
        if (after !== null) countAnchor(state, after, ADD);
      }
    }
    if (!sameReads(was, is, HEAP_READS)) {
      removeHeap(state, previous.id);
      addHeap(state, next.id, is);
    }
  },
  differs: (held, fresh) => {
    const heaps = firstDifference(held.heaps, fresh.heaps, 'heaps');
    if (heaps !== null) return heaps;
    for (const player of new Set([...held.players.keys(), ...fresh.players.keys()])) {
      const heldReach = held.players.get(player) ?? UNANCHORED;
      const where = reachDifference(player, heldReach, fresh, fresh.players.get(player) ?? UNANCHORED);
      if (where !== null) return where;
    }
    return null;
  },
};

/** A player the state never anchored reads as one whose anchors all went. */
const UNANCHORED: Reach = { anchors: new Map(), heapStock: new Map(), inReach: null, reachStale: false };

/** The anchors compare as kept; the heap total only once the held side settled it, against the fresh
 *  side settled now, since both are derived on read. */
function reachDifference(player: number, held: Reach, fresh: HudReach, freshReach: Reach): string | null {
  const at = `player ${player}`;
  const anchors = firstDifference(held.anchors, freshReach.anchors, `${at} anchors`);
  if (anchors !== null || held.reachStale) return anchors;
  if (freshReach.reachStale) settleReach(fresh, freshReach);
  return firstDifference(held.heapStock, freshReach.heapStock, `${at} heap stock`);
}

/** Derive a stale player's reach and heap total again from every heap: once per anchor change. */
function settleReach(state: HudReach, reach: Reach): void {
  reach.reachStale = false;
  reach.heapStock.clear();
  reach.inReach = reach.anchors.size === 0 ? null : heapReach([...reach.anchors.values()].map((a) => a.node));
  const inReach = reach.inReach;
  if (inReach === null) return;
  for (const heap of state.heaps.values()) {
    if (inReach(heap.node)) adjustInventory(reach.heapStock, heap.amounts, ADD);
  }
}

const NO_COUNTS: ReadonlyMap<number, never> = new Map<number, never>();

/** `player`'s maintained head-counts alone, without settling the stock reach; undefined with nobody. */
export function hudPeopleTotalsOf(
  snapshot: WorldSnapshot,
  player: number,
): Pick<PlayerHudTotals, 'population' | 'jobs' | 'heroes' | 'species'> | undefined {
  return indexesOf(snapshot).get(HUD_PEOPLE).get(player);
}

/** `player`'s maintained HUD figures over `snapshot`, or undefined for a player owning nothing. */
export function hudTotalsOf(snapshot: WorldSnapshot, player: number): PlayerHudTotals | undefined {
  const indexes = indexesOf(snapshot);
  const people = indexes.get(HUD_PEOPLE).get(player);
  const owned = ownedInventoryOf(snapshot).get(player);
  const state = indexes.get(HUD_REACH);
  const reach = state.players.get(player);
  if (reach?.reachStale) settleReach(state, reach);
  if (people === undefined && owned === undefined && reach === undefined) return undefined;
  return {
    population: people?.population ?? 0,
    jobs: people?.jobs ?? NO_COUNTS,
    heroes: people?.heroes ?? NO_COUNTS,
    species: people?.species ?? NO_COUNTS,
    owned: owned ?? NO_COUNTS,
    heapStock: reach?.heapStock ?? NO_COUNTS,
  };
}
