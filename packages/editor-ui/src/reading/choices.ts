import { buildSoundIndex } from '@open-northland/audio';
import { ANIMAL_PALETTE_BY_TRIBE } from '@open-northland/content/catalog/animal-roster';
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
  peopleTable,
} from '@open-northland/data';
import { type IdentityOffers, identityOffers } from '@open-northland/editor/objects';
import { compareLabels } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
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

/** A monster a line may make: its species, and the people and the job the content plays it as. */
export interface MonsterChoice {
  readonly species: string;
  readonly tribe: string;
  readonly job: string;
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
  /** The fighting trades but the heroes': the men an attack wave brings. */
  readonly soldiers: readonly ContentChoice[];
  readonly buildings: readonly ContentChoice[];
  /** The vehicles that carry people. */
  readonly ships: readonly ShipChoice[];
  /** The goods a settler wears or carries in a slot: weapons, armour, tools, shoes, potions, amulets. */
  readonly equipment: readonly ContentChoice[];
  /** The goods a soldier fights with. */
  readonly weapons: readonly ContentChoice[];
  /** The goods a man of trade `job` takes when a rule equips him, each with the slot it fills. */
  arming(job: string): readonly ArmingChoice[];
  /** The tribes of the living animals: those with an adult hit point pool. */
  readonly species: readonly ContentChoice[];
  /** The tribes of the living animals nobody claims as livestock. */
  readonly wildSpecies: readonly ContentChoice[];
  /** Every job a person is played as: none of an animal's age or a vehicle's crew. */
  readonly jobs: readonly ContentChoice[];
  /** Who a person of people `tribe` may be, as its permissions offer; nothing for a tribe that is no
   *  people. */
  offersOf(tribe: string): IdentityOffers;
  /** The monsters, a species each, in the content's order. */
  readonly monsters: readonly MonsterChoice[];
  /** The slot of a person's equipment `good` fills; undefined for a good no slot takes. */
  equipSlot(good: string): EquipCategory | undefined;
  /** The ages a line gives an animal, each named as the game names the job it is played by. */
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
  /** The game's vertex colour table, whose colours a tint slot offers; empty when the content has none. */
  readonly tintPalette: readonly number[];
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
export function repeatedNames(list: readonly Pick<ContentChoice, 'name'>[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { name } of list) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return repeated;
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
  // Only the animals the editor places: living records with a drawn body. Decorative swarms
  // (butterflies) and species without a look (dromedaries) stand unseen or are never simulated.
  const animalTribes = new Set(
    content.animals
      .filter((animal) => (animal.hitpointsAdult ?? 0) > 0 && ANIMAL_PALETTE_BY_TRIBE.has(animal.tribeType))
      .map((animal) => animal.tribeType),
  );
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
    ...new Set(
      content.jobs.map((job) => job.id).filter((slug) => names.people.identityOf(slug) !== undefined),
    ),
  ]);
  const table = peopleTable(content);
  const offers = new Map<string, IdentityOffers>();
  const offersOf = (tribe: string): IdentityOffers => {
    let held = offers.get(tribe);
    if (held === undefined) {
      held = identityOffers(table, names.people, tribe);
      offers.set(tribe, held);
    }
    return held;
  };
  const equipSlots = new Map(
    content.goods.flatMap(({ id, equip }) => (equip === undefined ? [] : [[id, equip.category] as const])),
  );
  return {
    tribes: choices(
      'tribe',
      systems.playableTribes(content).map((tribe) => tribe.id),
    ),
    soldiers: choices(
      'job',
      content.jobs.filter((job) => systems.isSoldierJob(content, job.typeId)).map((job) => job.id),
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
          equip !== undefined && systems.mayStartWith(content.jobs, job, equip)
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
    offersOf,
    monsters: table.monsters,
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
    tintPalette: content.vertexPalette,
  };
}
