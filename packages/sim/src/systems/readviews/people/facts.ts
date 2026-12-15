import type { ContentSet } from '@open-northland/data';
import {
  Age,
  Equipment,
  Female,
  Hero,
  Monster,
  Settler,
  type SettlerIdentity,
  type SettlerView,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import { EMPTY_BLOCK, PAGE_BITS, PAGE_MASK, PAGE_SIZE, PagedBlocks } from '../../../ecs/paged-blocks.js';
import type { ChangeFeed, Component, Entity, World } from '../../../ecs/world.js';
import { isFighterJob, isSoldierJob } from '../jobs.js';
import { foldSettler } from './fold.js';
import { classIdentity } from './played-identity.js';

/** Every store a fact reads: a write to one of them, of membership or value, forgets the entity's facts. */
const INPUTS: readonly Component<unknown>[] = [Settler, Equipment, Age, Female, Hero, Monster];

const NO_JOB = -1;
const NO_GOOD = -1;
/** {@link PersonFacts} roles bits. */
export const FIGHTER_ROLE = 1;
export const SOLDIER_ROLE = 2;
/** What a cell holds in every column while its entity's facts are not derived, so each answer reads
 *  its own column alone. */
const UNDERIVED = -2;
const UNDERIVED_ROLES = 0xff;

/**
 * Per world and content, what each asked-about entity is played as and is: the folds of its person
 * (`foldSettler`), the good in its weapon slot and its combat role, held until a write to one of the
 * {@link INPUTS} names the entity. Every system asks what a settler is many times a tick, while a whole
 * settlement changes it a few times a tick, so a held answer replaces a chain of component reads and
 * content lookups. The cells share 64-id pages as the component stores do, so the memory follows the
 * pages of the entities asked about rather than every id ever allocated.
 */
class PersonFacts {
  private readonly blocks = new PagedBlocks((capacity) => this.grow(capacity));
  private pages = this.blocks.pages;
  /** Per cell, the played identity, or null for an entity without a {@link Settler}. */
  private identities: Array<SettlerIdentity | null | undefined> = new Array(PAGE_SIZE).fill(undefined);
  /** Per cell, the job the person holds (`foldSettler` unarmed), or {@link NO_JOB}. */
  private personJobs = new Int32Array(PAGE_SIZE).fill(UNDERIVED);
  /** Per cell, the good in the weapon slot, or {@link NO_GOOD}. */
  private weaponGoods = new Int32Array(PAGE_SIZE).fill(UNDERIVED);
  private roles = new Uint8Array(PAGE_SIZE).fill(UNDERIVED_ROLES);

  constructor(
    private readonly world: World,
    readonly content: ContentSet,
    readonly feed: ChangeFeed,
  ) {}

  // Each answer derives before it reads the column again: a derivation that takes a new block replaces
  // the columns.
  identity(e: Entity): SettlerIdentity | null {
    const identity = this.identities[this.cellOf(e)];
    if (identity !== undefined) return identity;
    const cell = this.derive(e);
    return this.identities[cell] ?? null;
  }

  personJob(e: Entity): number | null {
    let job = this.personJobs[this.cellOf(e)] as number;
    if (job === UNDERIVED) {
      const cell = this.derive(e);
      job = this.personJobs[cell] as number;
    }
    return job === NO_JOB ? null : job;
  }

  weaponGood(e: Entity): number | undefined {
    let good = this.weaponGoods[this.cellOf(e)] as number;
    if (good === UNDERIVED) {
      const cell = this.derive(e);
      good = this.weaponGoods[cell] as number;
    }
    return good === NO_GOOD ? undefined : good;
  }

  roleBits(e: Entity): number {
    const roles = this.roles[this.cellOf(e)] as number;
    if (roles !== UNDERIVED_ROLES) return roles;
    const cell = this.derive(e);
    return this.roles[cell] as number;
  }

  /** The cell of `e`'s facts, once the writes logged since the last call forgot theirs. */
  private cellOf(e: Entity): number {
    if (this.feed.pending) this.forgetWritten();
    return ((this.pages[e >>> PAGE_BITS] as number) << PAGE_BITS) | (e & PAGE_MASK);
  }

  private derive(e: Entity): number {
    const page = e >>> PAGE_BITS;
    const block = this.blocks.acquire(page);
    this.pages = this.blocks.pages;
    this.blocks.retain(block);
    const cell = (block << PAGE_BITS) | (e & PAGE_MASK);
    const settler = this.world.tryGet(e, Settler);
    if (settler === undefined) {
      this.identities[cell] = null;
      this.personJobs[cell] = NO_JOB;
      this.weaponGoods[cell] = NO_GOOD;
      this.roles[cell] = 0;
      return cell;
    }
    const played = foldSettler(this.world, this.content, e, settler, true);
    this.identities[cell] = identityOf(this.content, settler, played);
    this.personJobs[cell] = foldSettler(this.world, this.content, e, settler, false) ?? NO_JOB;
    this.weaponGoods[cell] = this.world.tryGet(e, Equipment)?.weapon?.goodType ?? NO_GOOD;
    this.roles[cell] = rolesOf(this.world, this.content, e, settler);
    return cell;
  }

  /** Forget the facts of every entity a write named since the last call; an overflowed feed forgets all. */
  private forgetWritten(): void {
    if (this.feed.drain(this.forget)) {
      const held: Entity[] = [];
      this.forEachHeld((e) => held.push(e));
      for (const e of held) this.forget(e);
    }
  }

  private readonly forget = (e: Entity): void => {
    const page = e >>> PAGE_BITS;
    const block = this.blocks.blockOf(page);
    if (block === EMPTY_BLOCK) return;
    const cell = (block << PAGE_BITS) | (e & PAGE_MASK);
    if (this.identities[cell] === undefined) return;
    this.identities[cell] = undefined;
    this.personJobs[cell] = UNDERIVED;
    this.weaponGoods[cell] = UNDERIVED;
    this.roles[cell] = UNDERIVED_ROLES;
    this.blocks.release(page, block);
  };

  private forEachHeld(visit: (e: Entity, cell: number) => void): void {
    this.blocks.forEachPage((page, block) => {
      for (let offset = 0; offset < PAGE_SIZE; offset++) {
        const cell = (block << PAGE_BITS) | offset;
        if (this.identities[cell] !== undefined) visit(((page << PAGE_BITS) | offset) as Entity, cell);
      }
    });
  }

  /** A message per held entity whose facts differ from a fresh derivation, apart from those a logged
   *  write will forget. */
  verify(): string[] {
    const out: string[] = [];
    this.forEachHeld((e, cell) => {
      if (this.feed.has(e)) return;
      const held = this.identities[cell] ?? null;
      const settler = this.world.tryGet(e, Settler);
      let same = settler === undefined ? held === null : held !== null;
      if (settler !== undefined && held !== null) {
        const played = foldSettler(this.world, this.content, e, settler, true);
        const job = foldSettler(this.world, this.content, e, settler, false) ?? NO_JOB;
        same =
          held === identityOf(this.content, settler, played) &&
          this.personJobs[cell] === job &&
          this.weaponGoods[cell] === (this.world.tryGet(e, Equipment)?.weapon?.goodType ?? NO_GOOD) &&
          this.roles[cell] === rolesOf(this.world, this.content, e, settler);
      }
      if (!same) out.push(`person facts of entity ${e} are stale: a write the change feed missed`);
    });
    return out;
  }

  private grow(capacity: number): void {
    const cells = capacity << PAGE_BITS;
    const identities = this.identities;
    for (let i = identities.length; i < cells; i++) identities.push(undefined);
    this.personJobs = grown(this.personJobs, new Int32Array(cells).fill(UNDERIVED));
    this.weaponGoods = grown(this.weaponGoods, new Int32Array(cells).fill(UNDERIVED));
    this.roles = grown(this.roles, new Uint8Array(cells).fill(UNDERIVED_ROLES));
  }
}

/** The settler's own component while the fold plays it as its stored job, else the shared identity. */
function identityOf(content: ContentSet, settler: SettlerView, played: number | null): SettlerIdentity {
  return played === settler.jobType
    ? (settler as SettlerIdentity)
    : classIdentity(content, settler.tribe, played);
}

/** A role reads the stored job, not the one it is played as; a monster, who holds none, its species. */
function rolesOf(world: World, content: ContentSet, e: Entity, settler: SettlerView): number {
  const jobType = settler.jobType;
  if (jobType === null) return monsterFights(world, content, e) ? FIGHTER_ROLE | SOLDIER_ROLE : 0;
  return (
    (isFighterJob(content, jobType) ? FIGHTER_ROLE : 0) | (isSoldierJob(content, jobType) ? SOLDIER_ROLE : 0)
  );
}

/** Whether the species of monster `e` fights; false for anyone but a monster. */
export function monsterFights(world: World, content: ContentSet, e: Entity): boolean {
  const species = world.tryGet(e, Monster)?.species;
  return species !== undefined && contentIndex(content).species.get(species)?.fights === true;
}

function grown<A extends Int32Array | Uint8Array>(column: A, next: A): A {
  next.set(column);
  return next;
}

const worldFacts = new WeakMap<World, PersonFacts>();
/** The facts asked last, so one world's reads skip the weak-map lookup. The strong reference keeps that
 *  world alive until another is asked. */
let lastFacts: PersonFacts | undefined;
let lastWorld: World | undefined;

function factsOf(world: World, content: ContentSet): PersonFacts {
  if (world === lastWorld && lastFacts !== undefined && lastFacts.content === content) return lastFacts;
  let facts = worldFacts.get(world);
  if (facts === undefined) {
    world.registerCacheVerifier('personFacts', () => worldFacts.get(world)?.verify() ?? []);
  }
  if (facts === undefined || facts.content !== content) {
    // Another content answers anew: its facts start empty over the world's one feed.
    const feed = facts?.feed ?? world.watchChanges(INPUTS, INPUTS);
    feed.drain(ignore);
    facts = new PersonFacts(world, content, feed);
    worldFacts.set(world, facts);
  }
  lastWorld = world;
  lastFacts = facts;
  return facts;
}

function ignore(): void {}

/** The identity `e` is played as (`settlerIdentity`), or null when `e` holds no {@link Settler}. */
export function heldIdentity(world: World, content: ContentSet, e: Entity): SettlerIdentity | null {
  return factsOf(world, content).identity(e);
}

/** The job `e` holds (`personJobOf`), null for an entity without a {@link Settler}. */
export function heldPersonJob(world: World, content: ContentSet, e: Entity): number | null {
  return factsOf(world, content).personJob(e);
}

/** The good in `e`'s weapon slot, read off its {@link Equipment}. */
export function heldWeaponGood(world: World, content: ContentSet, e: Entity): number | undefined {
  return factsOf(world, content).weaponGood(e);
}

/** `e`'s {@link FIGHTER_ROLE} and {@link SOLDIER_ROLE} bits; none for an entity without a
 *  {@link Settler}. */
export function heldRoles(world: World, content: ContentSet, e: Entity): number {
  return factsOf(world, content).roleBits(e);
}
