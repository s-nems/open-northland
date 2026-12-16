import { type ContentSet, MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  Age,
  Armor,
  Equipment,
  type EquipmentData,
  Female,
  Hero,
  MissionBehaviour,
  Monster,
  Settler,
} from '../../components/index.js';
import { type ContentIndex, contentIndex } from '../../core/content-index.js';
import { FeedHeldCells, FeedHeldTables, grown, type HeldColumns } from '../../ecs/feed-held-cells.js';
import { PAGE_BITS, PAGE_SIZE } from '../../ecs/paged-blocks.js';
import type { ChangeFeed, Component, Entity, World } from '../../ecs/world.js';
import { carriedStepTicksSaved } from '../equipment/index.js';
import type { AgeClass } from '../lifecycle/ageclass.js';
import { stageOf, trySettlerIdentity } from '../readviews/index.js';
import { isHeroJob } from '../readviews/jobs.js';

/** The step terms a walker carries from leg to leg, which {@link heldWalkTraits} holds. */
export interface WalkTraits {
  stepTicksSaved: number;
  equipmentWeight: number;
  age: AgeClass;
  walksSlowly: boolean;
  walksFast: boolean;
}

/** Every store a trait reads, the person's played identity included: a write to one, of membership or
 *  value, forgets the entity's traits. */
const INPUTS: readonly Component<unknown>[] = [
  Settler,
  Equipment,
  Age,
  Female,
  Hero,
  Monster,
  Armor,
  MissionBehaviour,
];

/** What a cell's saved-ticks column holds while its entity's traits are not derived. */
const UNDERIVED = -1;
/** The flags column: the age class's index in {@link AGE_CLASSES} in the low bits, then the script bits. */
const AGE_CLASSES: readonly AgeClass[] = ['adult', 'baby', 'child'];
const AGE_INDEX: Readonly<Record<AgeClass, number>> = { adult: 0, baby: 1, child: 2 };
const AGE_MASK = 3;
const WALKS_SLOWLY = 4;
const WALKS_FAST = 8;

/**
 * Per world and content, each asked-about walker's step terms that outlast a step: carried amulets,
 * equipment weight, age and the script's pace bits, held until a write to one of the {@link INPUTS}
 * names the walker. Read at every leg start, while a settlement rewrites them a few times a tick. Boots,
 * load, fatigue and pace change with the steps themselves and are read fresh by the caller.
 */
class WalkTraitsTable implements HeldColumns {
  private readonly cells: FeedHeldCells;
  private saved = new Int32Array(PAGE_SIZE).fill(UNDERIVED);
  private weights = new Int32Array(PAGE_SIZE);
  private flags = new Uint8Array(PAGE_SIZE);

  constructor(
    private readonly world: World,
    private readonly content: ContentSet,
    readonly feed: ChangeFeed,
  ) {
    this.cells = new FeedHeldCells(feed, this);
  }

  read(e: Entity, out: WalkTraits): void {
    let cell = this.cells.cellOf(e);
    if (this.saved[cell] === UNDERIVED) {
      // A walker that is no person may carry none of the inputs, so nothing would ever forget its cell.
      if (!this.world.has(e, Settler)) {
        Object.assign(out, deriveTraits(this.world, this.content, e));
        return;
      }
      cell = this.derive(e);
    }
    const flags = this.flags[cell] as number;
    out.stepTicksSaved = this.saved[cell] as number;
    out.equipmentWeight = this.weights[cell] as number;
    out.age = AGE_CLASSES[flags & AGE_MASK] as AgeClass;
    out.walksSlowly = (flags & WALKS_SLOWLY) !== 0;
    out.walksFast = (flags & WALKS_FAST) !== 0;
  }

  private derive(e: Entity): number {
    const cell = this.cells.hold(e);
    const traits = deriveTraits(this.world, this.content, e);
    this.saved[cell] = traits.stepTicksSaved;
    this.weights[cell] = traits.equipmentWeight;
    this.flags[cell] = packedFlags(traits);
    return cell;
  }

  isHeld(cell: number): boolean {
    return this.saved[cell] !== UNDERIVED;
  }

  clear(cell: number): void {
    this.saved[cell] = UNDERIVED;
  }

  /** A message per held walker whose traits differ from a fresh derivation, apart from those a logged
   *  write will forget. */
  verify(): string[] {
    const out: string[] = [];
    this.cells.forEachHeld((e, cell) => {
      if (this.feed.has(e)) return;
      const traits = deriveTraits(this.world, this.content, e);
      if (
        this.saved[cell] !== traits.stepTicksSaved ||
        this.weights[cell] !== traits.equipmentWeight ||
        this.flags[cell] !== packedFlags(traits)
      )
        out.push(`walk traits of entity ${e} are stale: a write the change feed missed`);
    });
    return out;
  }

  grow(capacity: number): void {
    const cells = capacity << PAGE_BITS;
    this.saved = grown(this.saved, new Int32Array(cells).fill(UNDERIVED));
    this.weights = grown(this.weights, new Int32Array(cells));
    this.flags = grown(this.flags, new Uint8Array(cells));
  }
}

function packedFlags(traits: WalkTraits): number {
  return (
    AGE_INDEX[traits.age] | (traits.walksSlowly ? WALKS_SLOWLY : 0) | (traits.walksFast ? WALKS_FAST : 0)
  );
}

function deriveTraits(world: World, content: ContentSet, e: Entity): WalkTraits {
  const flags = world.tryGet(e, MissionBehaviour)?.flags ?? 0;
  const settler = trySettlerIdentity(world, content, e);
  const equipment = world.tryGet(e, Equipment);
  const job = settler?.jobType ?? null;
  return {
    stepTicksSaved: equipment === undefined ? 0 : carriedStepTicksSaved(world, content, e, equipment),
    equipmentWeight:
      settler === undefined || isHeroJob(content, job)
        ? 0
        : equipmentWeight(world, e, contentIndex(content), equipment, settler.tribe, job),
    age: stageOf(world, e) ?? 'adult',
    walksSlowly: (flags & MISSION_BEHAVIOUR.WALKS_SLOWLY) !== 0,
    walksFast: (flags & MISSION_BEHAVIOUR.WALKS_FAST) !== 0,
  };
}

function equipmentWeight(
  world: World,
  e: Entity,
  index: ContentIndex,
  equipment: Readonly<EquipmentData> | undefined,
  tribe: number,
  job: number | null,
): number {
  const classWeapon = job === null ? undefined : index.weaponsByTribeAndJob.get(tribe)?.get(job);
  // The row of the job he is played as weighs while his slot is empty or holds that row's good, since
  // several rows share a good; any other good weighs as its first row.
  const weapon =
    equipment?.weapon == null || equipment.weapon.goodType === classWeapon?.goodType
      ? classWeapon
      : index.weaponByTribeAndGoodType.get(tribe)?.get(equipment.weapon.goodType);
  const armorClass = world.tryGet(e, Armor)?.armorClass;
  const armor =
    equipment?.armor != null
      ? index.armorByGoodType.get(equipment.armor.goodType)
      : armorClass === undefined
        ? undefined
        : index.armor.get(armorClass);
  return (weapon?.weight ?? 0) + (armor?.weight ?? 0);
}

const tables = new FeedHeldTables(
  'walkTraits',
  INPUTS,
  (world: World, content: ContentSet, feed) => new WalkTraitsTable(world, content, feed),
);

/** Write `e`'s held {@link WalkTraits} into `out`. */
export function heldWalkTraits(world: World, content: ContentSet, e: Entity, out: WalkTraits): void {
  tables.of(world, content).read(e, out);
}
