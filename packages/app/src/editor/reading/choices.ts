import { buildSoundIndex } from '@open-northland/audio';
import {
  ANIMAL_AGE_JOBS,
  ANIMAL_AGES,
  BUILDING_KIND,
  buildingLooks,
  CHEST_KINDS,
  CHEST_LANDSCAPE_SLUG,
  type ContentSet,
  type EquipCategory,
  type LogicSound,
  logicSoundName,
} from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { compareLabels } from '../../i18n/index.js';
import type { ContentNames } from './content-names.js';

/** A content name a form offers: its slug and its name in the shown language. */
export interface ContentChoice {
  readonly slug: string;
  readonly name: string;
}

/** A look of a building set at one of its stages, named as its house type: `slug` is the house type's.
 *  `tribe` is the slug of the nation whose buildings the set holds, undefined for a set every nation
 *  shares. `stageName` names the stage of a look of several; `mapOnly` marks a look only maps place. */
export interface HouseChoice extends ContentChoice {
  readonly set: string;
  readonly setName: string;
  readonly variant?: string;
  readonly stage: number;
  readonly stageName?: string;
  readonly mapOnly: boolean;
  readonly tribe: string | undefined;
}

/** The words a building's look is offered by: its set's name and the name of a stage of a look of
 *  `stages`, a wonder's by its own words. */
export interface HouseWords {
  setName(set: string): string;
  stageName(wonder: boolean, stages: number, stage: number): string;
}

/** A ship, the seats it has beside its commander's, the trades that may board it, and how far from it
 *  its door onto the shore lies, in hexes. */
export interface ShipChoice extends ContentChoice {
  readonly seats: number;
  readonly passengers: ReadonlySet<string>;
  readonly door: number;
}

/** A landscape graphic and the largest size a line may lay it at. */
export interface LandscapeChoice extends ContentChoice {
  readonly largest: number;
}

/** A good a tribute may ask for; `group` when any good of its food class pays it as well. */
export interface TributeGoodChoice extends ContentChoice {
  readonly group: boolean;
}

/** A good a rule may give a man, and the slot of his equipment it fills. */
export interface ArmingChoice extends ContentChoice {
  readonly slot: EquipCategory;
}

/** The sections a line that gives people lists its jobs in. */
export type PeopleJobSection = 'soldiers' | 'civilians' | 'others';

/** The jobs of one section of a line that gives people. */
export interface PeopleJobs {
  readonly section: PeopleJobSection;
  readonly jobs: readonly ContentChoice[];
}

/** A script sound, the sound bank's own name of the group that plays it, else its own, and the group's
 *  clips, one of which a play picks; none for a group the data leaves silent. */
export interface SoundChoice {
  readonly sound: LogicSound;
  readonly label: string;
  readonly clips: readonly string[];
}

/** What the forms and the slots of the Reguły stage offer from the content, each list by name. */
export interface ContentChoices {
  /** The playable tribes. */
  readonly tribes: readonly ContentChoice[];
  /** The trades that fight, soldiers and heroes: the only men a siege spawns. */
  readonly fighters: readonly ContentChoice[];
  /** The fighting trades but the heroes': the men an attack wave brings. */
  readonly soldiers: readonly ContentChoice[];
  readonly buildings: readonly ContentChoice[];
  /** The vehicles that carry people. */
  readonly ships: readonly ShipChoice[];
  /** The land vehicles with a hold. */
  readonly carts: readonly ContentChoice[];
  /** The goods a settler wears or carries in a slot: weapons, armour, tools, shoes, potions, amulets. */
  readonly equipment: readonly ContentChoice[];
  /** The goods a soldier fights with, which a weapon upgrade trades. */
  readonly weapons: readonly ContentChoice[];
  /** The goods a man of trade `job` takes when a rule equips him, each with the slot it fills. */
  arming(job: string): readonly ArmingChoice[];
  /** The tribes of the animals. */
  readonly species: readonly ContentChoice[];
  /** The tribes of the animals nobody claims as livestock. */
  readonly wildSpecies: readonly ContentChoice[];
  /** Every job but an animal's age. */
  readonly jobs: readonly ContentChoice[];
  /** The jobs a line that gives people offers, every one of {@link jobs} once, by section: the soldiers
   *  in the content's order of their weapon classes, the grown civilians and trades by name, then the
   *  children, heroes and the jobs of vehicles by name. */
  readonly peopleJobs: readonly PeopleJobs[];
  /** The slot of a person's equipment `good` fills; undefined for a good no slot takes. */
  equipSlot(good: string): EquipCategory | undefined;
  /** The ages an animal spawns at. */
  readonly ages: readonly ContentChoice[];
  readonly vehicles: readonly ContentChoice[];
  readonly goods: readonly ContentChoice[];
  /** The goods a payer can pay a tribute with: some building stocks the good, or a food of its class. */
  readonly tributeGoods: readonly TributeGoodChoice[];
  /** Every look of every building set at each of its stages, ordered by name. */
  readonly houses: readonly HouseChoice[];
  readonly landscapes: readonly LandscapeChoice[];
  /** The `[GfxLandscape]` names of the closed chests, the wooden one first. */
  readonly chests: readonly string[];
  /** The ids a group of the sound bank binds, in order. */
  readonly sounds: readonly SoundChoice[];
}

/**
 * The goods a tribute may ask for, by name: a payment takes a good from the payer's buildings, and a food
 * is met by any food of its class one of them stocks (`systems.edibleClassOf`), so a good no building
 * stocks, with no food of its class stocked either, can never be paid.
 */
function tributeGoods(content: ContentSet, names: ContentNames): TributeGoodChoice[] {
  const stocked = new Set(content.buildings.flatMap((building) => building.stock.map((row) => row.goodType)));
  const compare = compareLabels();
  return content.goods
    .flatMap((good) => {
      const kin = systems.edibleClassOf(content, systems.edibleGoodFormOf(content, good.typeId));
      const payable = kin.length > 0 ? kin.some((each) => stocked.has(each)) : stocked.has(good.typeId);
      return payable ? [{ slug: good.id, name: names.content('good', good.id), group: kin.length > 1 }] : [];
    })
    .sort((a, b) => compare(a.name, b.name));
}

/** The names two entries of `list` share, which a list tells apart by each entry's own name. */
export function repeatedNames(list: readonly ContentChoice[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { name } of list) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return repeated;
}

/** The jobs `jobtypes.ini` gives an animal for its age, which no person takes. */
const AGE_JOBS: readonly string[] = Object.values(ANIMAL_AGE_JOBS);

/** The section of `job` among the jobs of a line that gives people, by its role in the content: a
 *  soldier class, a child, a hero or a vehicle's job, else a grown civilian or trade. */
function sectionOf(content: ContentSet, vehicleJobs: ReadonlySet<number>, job: number): PeopleJobSection {
  if (systems.isSoldierJob(content, job)) return 'soldiers';
  if (systems.isNonWorkingAge(job) || systems.isHeroJob(content, job) || vehicleJobs.has(job))
    return 'others';
  return 'civilians';
}

/** {@link ContentChoices.peopleJobs} of `jobs`, the content's jobs but the animals' ages. */
function peopleJobs(content: ContentSet, jobs: readonly ContentChoice[]): PeopleJobs[] {
  const vehicleJobs = new Set(content.vehicles.map((vehicle) => vehicle.jobId));
  const typeOf = new Map(content.jobs.map((job) => [job.id, job.typeId]));
  const sections = new Map<PeopleJobSection, ContentChoice[]>([
    ['soldiers', []],
    ['civilians', []],
    ['others', []],
  ]);
  for (const job of jobs) {
    const type = typeOf.get(job.slug);
    if (type !== undefined) sections.get(sectionOf(content, vehicleJobs, type))?.push(job);
  }
  // The soldiers keep the content's order, which runs through the weapon classes.
  sections.get('soldiers')?.sort((a, b) => (typeOf.get(a.slug) ?? 0) - (typeOf.get(b.slug) ?? 0));
  return [...sections].map(([section, listed]) => ({ section, jobs: listed }));
}

export function contentChoices(
  content: ContentSet,
  names: ContentNames,
  houseWords: HouseWords,
): ContentChoices {
  const compare = compareLabels();
  const byName = <Choice extends ContentChoice>(list: Choice[]): Choice[] =>
    list.sort((a, b) => compare(a.name, b.name));
  const choices = (kind: Parameters<ContentNames['content']>[0], slugs: readonly string[]) =>
    byName(slugs.map((slug) => ({ slug, name: names.content(kind, slug) })));
  const vehicles = content.vehicles;
  const cart = (vehicle: (typeof vehicles)[number]) =>
    !systems.isShipVehicle(vehicle) && !systems.isSiegeVehicle(vehicle);
  const animalTribes = new Set(content.animals.map((animal) => animal.tribeType));
  const livestock = new Set(
    content.animals.filter((animal) => animal.catchable).map((animal) => animal.tribeType),
  );
  const tribeSlugs = new Map(content.tribes.map((tribe) => [tribe.typeId, tribe.id]));
  const looks = buildingLooks(content);
  const buildingKinds = new Map(content.buildings.map((row) => [row.typeId, row.kind]));
  const logicTypes = new Map(content.landscape.map((type) => [type.typeId, type]));
  // The clips each logic sound plays, as the game's sound bank binds them.
  const sounds = buildSoundIndex(content.sounds, [], []).groupsByLogicSoundType;
  const jobs = choices('job', [
    ...new Set(content.jobs.map((job) => job.id).filter((slug) => !AGE_JOBS.includes(slug))),
  ]);
  const equipSlots = new Map(
    content.goods.flatMap(({ id, equip }) => (equip === undefined ? [] : [[id, equip.category] as const])),
  );
  return {
    tribes: choices(
      'tribe',
      systems.playableTribes(content).map((tribe) => tribe.id),
    ),
    fighters: choices(
      'job',
      content.jobs.filter((job) => systems.isFighterJobRow(job)).map((job) => job.id),
    ),
    soldiers: choices(
      'job',
      content.jobs
        .filter((job) => systems.isFighterJobRow(job) && !systems.isHeroJobRow(job))
        .map((job) => job.id),
    ),
    buildings: choices(
      'houseType',
      content.buildings.map((building) => building.id),
    ),
    ships: byName(
      vehicles
        .filter((vehicle) => systems.isShipVehicle(vehicle))
        .map((vehicle) => ({
          slug: vehicle.id,
          name: names.content('vehicleType', vehicle.id),
          seats: vehicle.passengerSlots,
          door: vehicle.passengerVector?.distance ?? 0,
          passengers: new Set(
            content.jobs.filter((job) => vehicle.passengerJobs.includes(job.typeId)).map((job) => job.id),
          ),
        })),
    ),
    carts: choices(
      'vehicleType',
      vehicles.filter(cart).map((vehicle) => vehicle.id),
    ),
    equipment: choices(
      'good',
      content.goods.filter((good) => good.equip !== undefined).map((good) => good.id),
    ),
    weapons: choices(
      'good',
      content.goods.filter((good) => good.equip?.category === 'weapon').map((good) => good.id),
    ),
    arming: (job) =>
      byName(
        content.goods.flatMap(({ id, equip }) =>
          equip !== undefined && systems.mayStartWith(job, equip)
            ? [{ slug: id, name: names.content('good', id), slot: equip.category }]
            : [],
        ),
      ),
    species: choices(
      'tribe',
      content.tribes.filter((tribe) => animalTribes.has(tribe.typeId)).map((tribe) => tribe.id),
    ),
    wildSpecies: choices(
      'tribe',
      content.tribes
        .filter((tribe) => animalTribes.has(tribe.typeId) && !livestock.has(tribe.typeId))
        .map((tribe) => tribe.id),
    ),
    jobs,
    peopleJobs: peopleJobs(content, jobs),
    equipSlot: (good) => equipSlots.get(good),
    // An age reads as the content's name of the job an animal of that age holds.
    ages: ANIMAL_AGES.filter((age) => content.jobs.some((job) => job.id === ANIMAL_AGE_JOBS[age])).map(
      (age) => ({ slug: age, name: names.content('job', ANIMAL_AGE_JOBS[age]) }),
    ),
    vehicles: choices(
      'vehicleType',
      vehicles.map((vehicle) => vehicle.id),
    ),
    goods: choices(
      'good',
      content.goods.map((good) => good.id),
    ),
    tributeGoods: tributeGoods(content, names),
    // Set by set in the pack's order, the looks of each by name.
    houses: looks.sets.flatMap((set) => {
      const setName = houseWords.setName(set.id);
      const tribe = set.nation === undefined ? undefined : tribeSlugs.get(set.nation);
      return byName(
        looks.looksOf(set.id).flatMap(({ houseType, typeId, variant, stageLevels, mapOnly }) => {
          const wonder = buildingKinds.get(typeId) === BUILDING_KIND.wonder;
          const stages = stageLevels.length;
          return stageLevels.map((_, stage) => ({
            slug: houseType,
            set: set.id,
            setName,
            ...(variant === undefined ? {} : { variant }),
            stage,
            ...(stages > 1 ? { stageName: houseWords.stageName(wonder, stages, stage) } : {}),
            mapOnly,
            tribe,
            name: names.content('houseType', houseType),
          }));
        }),
      );
    }),
    landscapes: byName(
      content.landscapeGfx.flatMap(({ editName, maxValency, logicType }) => {
        if (editName === undefined) return [];
        const ofType = logicTypes.get(logicType)?.maxValency ?? 0;
        return [{ slug: editName, name: editName, largest: Math.min(maxValency ?? ofType, ofType) }];
      }),
    ),
    chests: CHEST_KINDS.flatMap((kind) => {
      const type = content.landscape.find((row) => row.id === CHEST_LANDSCAPE_SLUG[kind])?.typeId;
      const graphic = content.landscapeGfx.find((row) => row.logicType === type)?.editName;
      return type === undefined || graphic === undefined ? [] : [graphic];
    }),
    sounds: [...sounds]
      .sort(([a], [b]) => a - b)
      .flatMap(([code, clips]) => {
        const sound = logicSoundName(code);
        return sound === undefined ? [] : [{ sound, label: names.sound(sound) ?? sound, clips }];
      }),
  };
}
