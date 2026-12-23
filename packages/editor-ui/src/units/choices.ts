import { PROFESSIONS } from '@open-northland/content/catalog/professions';
import { heroFigures } from '@open-northland/content/settler-gfx/hero-figures';
import {
  BUILDING_KIND,
  type BuildingLookEntry,
  buildingLooks,
  CIVILIAN_PROFESSION,
  type ContentSet,
  type EquipCategory,
  type EquipClass,
  FEMALE_SEX,
  type FootprintCell,
  type MapNode,
  type PeopleIndex,
  type PersonIdentity,
  peopleIndex,
  peopleTable,
  playsFemale,
  SOLDIER_PROFESSION,
  stageOfJob,
  variantLook,
  withPlayedPosts,
} from '@open-northland/data';
import type { HouseWaterOf } from '@open-northland/editor/check';
import {
  type BodyTakes,
  type BuildingHouse,
  type CrewRules,
  type EquipmentHolds,
  type FamilyRules,
  houseOf,
  houseStage,
  type IdentityOffers,
  identityOffers,
  type JobOf,
  jobOfPerson,
  type LinkRules,
} from '@open-northland/editor/objects';
import {
  type BanKind,
  type BuildingGround,
  type HeadquartersTest,
  type HouseOf,
  type MonsterTest,
  monsterTest,
  offsetNode,
} from '@open-northland/editor/players';
import type { SentenceNames } from '@open-northland/editor/rules';
import { compareLabels, tribeName } from '@open-northland/i18n';
import { stockSlotsForType, systems } from '@open-northland/sim';

/** A content name the editor offers: its slug and its name in the shown language, with the slug as a
 *  detail where another record of the list has the same name. */
export interface NamedSlug {
  readonly slug: string;
  readonly name: string;
  readonly detail?: string;
}

/** What the editor offers and names for units and players from the content, the same on every map. */
export interface PlayerChoices {
  /** The civilizations a player may be, by name. */
  readonly tribes: readonly NamedSlug[];
  /** Whether a player may be of people `tribe` as a monster people, which only the map's plan plays. */
  readonly isMonster: MonsterTest;
  /** What a ban of a player of `tribe` can act on, each kind by name: the trades a settler takes up, the
   *  soldier once for every class, each by the slug of the job it is played as; the buildings and the
   *  goods made or gathered, of those the tribe has. A tribe the content lacks has none. */
  bansOf(tribe: string): Readonly<Record<BanKind, readonly NamedSlug[]>>;
  /** The trades and soldier classes a settler of `tribe` may take up, by name: what the people offers,
   *  a soldier class only with a weapon it binds to it. None for a tribe that is no people. */
  tradesOf(tribe: string): readonly NamedSlug[];
  /** The content's people: the job each identity is played as, and the identity that names a job. */
  readonly played: PeopleIndex;
  /** The job slug the content plays a placed person as, by which the choices here know him. */
  readonly jobOf: JobOf;
  /** The buildings a paper of a player of `tribe` may put up, by name. */
  buildingsOf(tribe: string): readonly NamedSlug[];
  readonly isHeadquarters: HeadquartersTest;
  /** Whether a building of `house` is a vehicle's house, which the game stands on the map as its
   *  vehicle. */
  readonly isVehicleHouse: HeadquartersTest;
  /** The houses a start's buildings stand as for each tribe. */
  readonly houses: HouseOf;
  /** The building `house` is of, its type and the tribe its record is of; undefined for a house the
   *  content lacks. */
  houseType(house: BuildingHouse): HouseType | undefined;
  /** The people the house record of `house` is of, whose art draws it; undefined for a house the
   *  content lacks. */
  houseTribe(house: BuildingHouse): string | undefined;
  /** The people whose building set `house` is of; undefined for a set every nation shares and for a
   *  house the content lacks. */
  houseNation(house: BuildingHouse): string | undefined;
  /** The look `tribe` puts building `slug` up as, from its own set or one every nation shares: at its
   *  first stage, a wonder at its last, the finished wonder. */
  houseOfType(slug: string, tribe: string): BuildingHouse | undefined;
  /** The building sets, in the pack's order. */
  readonly buildingSets: readonly BuildingSetChoice[];
  /** The building types set `set` has a look of, in the pack's order of their first looks. */
  typesIn(set: string): readonly string[];
  /** The sets with a look of building type `houseType`, in the pack's order. */
  setsWith(houseType: string): readonly BuildingSetChoice[];
  /** The looks of the type of `house` in its set, in the pack's order; none for a pair the content
   *  lacks. */
  looksOf(house: BuildingHouse): readonly HouseLook[];
  /** The house „Postaw” puts building type `houseType` of set `set` up as: the look a nation building
   *  with the set builds, else the pair's first, at its first stage; a wonder at its last, the finished
   *  wonder, whose earlier stages are its ruin and building stages. Undefined where the set lacks the
   *  type. */
  houseIn(set: string, houseType: string): BuildingHouse | undefined;
  /** `house` moved to set `set`: the look of the same variant where the set has it, else the one
   *  {@link houseIn} puts up, at the same stage where that look has it, else at its last. Undefined
   *  where the set lacks the type. */
  inSet(house: BuildingHouse, set: string): BuildingHouse | undefined;
  /** The goods a building of `house` stores, each with what its slot holds as the game reads it before a
   *  lobby's storage rule multiplies a store's; undefined for a house the content lacks. */
  stockSlots(house: BuildingHouse): ReadonlyMap<string, number> | undefined;
  /** The hit points a building of `house` has in full, as the game gives its type for the record's
   *  people; undefined for a house the content lacks or a type without any. */
  hitpoints(house: BuildingHouse): number | undefined;
  /** Whether a building of `house` has a higher tier to rise to; false for a house the content lacks. */
  upgrades(house: BuildingHouse): boolean;
  /** Whether a building of `house` may go without a stock limit: a storehouse, the barracks or a tower
   *  that stores goods; false for a house the content lacks. */
  unlimitedStock(house: BuildingHouse): boolean;
  /** The ground a building of `house` takes with its anchor at `at`, as the game's placement reads its
   *  footprint; null for one without a footprint. */
  footprint(house: BuildingHouse, at: MapNode): BuildingGround | null;
  readonly houseWater: HouseWaterOf;
  /** What a building and a person are to a person's home and workplace link. */
  readonly linkRules: LinkRules;
  /** What a person is to a marriage and a child. */
  readonly familyRules: FamilyRules;
  /** What a person may be, by name: a life stage, a trade or a soldier class. */
  readonly people: readonly NamedSlug[];
  /** The heroes a person of people `tribe` may be, by name: those it draws with the hero's own figure. */
  heroesOf(tribe: string): readonly NamedSlug[];
  /** Who a person of people `tribe` may be: the professions, weapons, heroes and civilians it offers;
   *  nothing for a tribe that is no people. */
  offersOf(tribe: string): IdentityOffers;
  /** The life stages a person may stand in without a trade, youngest first: babies, children, a woman
   *  and a man. */
  readonly lifeStages: readonly NamedSlug[];
  /** The monsters a map may place, by the monster's name. */
  readonly monsters: readonly Monster[];
  /** The monster peoples, each as the form a monster of it stands as where its form is not told. */
  readonly monsterPeoples: readonly Monster[];
  /** The wonders, by name, each with the people whose house records draw it. */
  readonly wonders: readonly (NamedSlug & { readonly tribe: string })[];
  readonly body: BodyChoices;
  /** The goods a person of trade `job` may be held to gather off the map, by name: those the game's work
   *  flag takes for the trade. None for a trade that gathers nothing by a flag. */
  gatherGoods(job: string): readonly NamedSlug[];
  /** What vehicle type `vehicle` carries: the goods it takes, and how many units in all. Undefined for a
   *  type that carries nothing or that the content lacks. */
  cargo(vehicle: string): { readonly room: number; readonly goods: ReadonlySet<string> } | undefined;
  /** The tracks of work experience a placed person may start with: each by the trade it belongs to and
   *  by what it is experience in, the goods it counts or nothing for the trade's general one. */
  readonly experienceTracks: readonly ExperienceTrackChoice[];
  /** Whether trade `job` is a hero's, whom the game gives no experience from the map. */
  isHero(job: string): boolean;
  /** Whom each vehicle type seats, as the game's attach gate does. */
  readonly crewRules: CrewRules;
  /** Every good, by name. */
  readonly goods: readonly NamedSlug[];
  readonly equipment: EquipmentChoices;
  /** A tribe, profession, building or good as the game names it; undefined for one the content lacks. */
  name(kind: NamedKind, slug: string): string | undefined;
  /** An attitude as the game names it. */
  readonly stance: SentenceNames['stance'];
}

/** A track of work experience: its slug, its trade's slug and name, and the names of the goods whose
 *  making it counts, none for the trade's general track. */
export interface ExperienceTrackChoice {
  readonly slug: string;
  readonly job: string;
  readonly jobName: string;
  readonly goods: readonly string[];
}

/** A monster as a map places it: its species, the people and the trade the content plays it as, the
 *  people's name, and the trade's name for a form that is not the people's own. */
export interface Monster {
  readonly species: string;
  readonly tribe: string;
  readonly job: string;
  readonly name: string;
  readonly form?: string;
}

/** What a placed person may hold, by the game's rule of who holds what. */
export interface EquipmentChoices {
  /** The goods a person of trade `job` may hold in `slot` from the start, by name. */
  held(job: string, slot: EquipCategory): readonly NamedSlug[];
  readonly holds: EquipmentHolds;
  /** What a person of trade `job` is to his gear: a hero with fixed arms, a fighter whose trade gives
   *  his weapon, or a civilian, who holds no arms. */
  wearer(job: string): 'hero' | 'fighter' | 'civilian';
  /** The weapon good a person of trade `job` holds by his class; undefined for a trade without one. */
  classWeapon(job: string): NamedSlug | undefined;
}

/** What a placed person may be given of his own. */
export interface BodyChoices {
  readonly takes: BodyTakes;
  /** The hit points a person of people `tribe` has without his own. */
  pool(tribe: string): number;
}

/** The kinds of content name the stage shows. */
export type NamedKind = 'tribe' | 'job' | 'houseType' | 'good';

/** The building a house is of: its slug and type, and the house record it draws as with the record's
 *  tribe by type. */
export interface HouseType {
  readonly building: string;
  /** The look's row in `buildingLooks`, which its art is drawn by. */
  readonly look: number;
  readonly typeId: number;
  readonly tribe: number;
  readonly record: string;
}

/** A building set: its id and the slug of the people whose buildings it holds, undefined for a set every
 *  nation shares. */
export interface BuildingSetChoice {
  readonly id: string;
  readonly nation: string | undefined;
}

/** A look of a building type in a set: the house it stands as at its first stage, its variant id where
 *  the pair has several looks, its stage count, and whether only a map places it, never a player. */
export interface HouseLook {
  readonly house: BuildingHouse;
  readonly variant: string | undefined;
  readonly stages: number;
  readonly mapOnly: boolean;
}

const civilian = (stage?: 'baby' | 'child', female = false): PersonIdentity => ({
  profession: CIVILIAN_PROFESSION,
  ...(stage === undefined ? {} : { stage }),
  ...(female ? { sex: FEMALE_SEX } : {}),
});
/** The life stages a start's people stand in besides their trades: children, women and men without a
 *  trade; never babies, which only a placed person starts as. */
const START_STAGES: readonly PersonIdentity[] = [
  civilian('child', true),
  civilian('child'),
  civilian(undefined, true),
  civilian(),
];
/** Every life stage a placed person may stand in without a trade, youngest first. */
const LIFE_STAGES: readonly PersonIdentity[] = [civilian('baby', true), civilian('baby'), ...START_STAGES];

/** The one seat a vehicle keeps for its commander. */
const COMMANDER_SEATS = 1;

/** The kinds of building a map may leave without a stock limit, of which those that store goods take it:
 *  storehouses and the headquarters, the barracks (a school stores none) and towers. */
const UNLIMITED_STOCK_KINDS: ReadonlySet<string> = new Set([
  BUILDING_KIND.storage,
  BUILDING_KIND.training,
  BUILDING_KIND.tower,
]);

const NO_BANS: Readonly<Record<BanKind, readonly NamedSlug[]>> = {
  profession: [],
  houseType: [],
  good: [],
};
/** The tribe type no people has, which a tribe the content lacks reads as. */
const NO_TRIBE = -1;

interface Typed {
  readonly typeId: number;
  readonly id: string;
}

/**
 * `figureNames`: a hero's name by the one look its people's figure wears, for a figure that is another
 * character than the one its trade is named after (`hero_ykol` draws Ykol in Hatchie's trade).
 */
export function playerChoices(
  content: ContentSet,
  names: Pick<SentenceNames, 'content' | 'stance'>,
  figureNames: Readonly<Record<string, string>> = {},
): PlayerChoices {
  const compare = compareLabels();
  const named = (
    kind: NamedKind,
    rows: readonly Typed[],
    ownName: (row: Typed) => string | undefined = () => undefined,
  ): NamedSlug[] => {
    const listed = rows.map((row) => ({ slug: row.id, name: ownName(row) ?? names.content(kind, row.id) }));
    const counts = new Map<string, number>();
    for (const { name } of listed) counts.set(name, (counts.get(name) ?? 0) + 1);
    return listed
      .map((row) => ((counts.get(row.name) ?? 0) > 1 ? { ...row, detail: row.slug } : row))
      .sort((a, b) => compare(a.name, b.name) || compare(a.slug, b.slug));
  };
  // A job ban stops a settler taking up the trade: the roster's trades, a workplace's or a tribe's
  // trades and the soldier classes. Life stages, heroes, animals and vehicles take up none.
  const trades = new Set([
    ...PROFESSIONS.map((profession) => profession.jobType),
    ...content.buildings.flatMap((building) => building.workers.map((worker) => worker.jobType)),
    ...content.tribes.flatMap((tribe) =>
      tribe.jobEnables.flatMap((edge) => (edge.kind === 'job' ? [edge.targetId] : [])),
    ),
  ]);
  const jobs = content.jobs.filter(
    (job) => trades.has(job.typeId) || systems.isSoldierJob(content, job.typeId),
  );
  const table = peopleTable(content);
  const played = peopleIndex(table);
  const jobOf = jobOfPerson(played);
  /** The jobs the content plays `identities` as, in their order. */
  const jobsOf = (identities: readonly PersonIdentity[]): string[] =>
    identities.flatMap((identity) => played.jobOf(identity) ?? []);
  const startStages = new Set(jobsOf(START_STAGES));
  // A ban of the soldier bans every class, so the classes that bear a weapon are no bans of their own.
  const armed = (job: Typed): boolean => {
    const identity = played.identityOf(job.id);
    return identity?.profession === SOLDIER_PROFESSION && identity.weapon !== undefined;
  };
  // A good ban stops a house making it and a settler gathering it.
  const made = new Set([
    ...content.buildings.flatMap((building) => building.produces),
    ...content.gatheringPipeline.map((gathered) => gathered.goodType),
  ]);
  const goods = content.goods.filter((good) => made.has(good.typeId));
  const tribes = new Map(content.tribes.map((tribe) => [tribe.id, tribe]));
  const tribeSlugs = new Map(content.tribes.map((tribe) => [tribe.typeId, tribe.id]));
  const jobRows = new Map(content.jobs.map((job) => [job.typeId, job]));
  const heroRows = new Map<number, Typed[]>();
  for (const { tribe, job } of heroFigures(content)) {
    const row = jobRows.get(job);
    if (row !== undefined) heroRows.set(tribe, [...(heroRows.get(tribe) ?? []), row]);
  }
  const figureOf = (tribe: number, job: number): string | undefined => {
    const looks = content.jobGraphics.find((row) => row.tribe === tribe && row.job === job)?.randomPalettes;
    const [look, ...more] = looks ?? [];
    return look === undefined || more.length > 0 ? undefined : figureNames[look];
  };
  const heroesOf = new Map(
    [...heroRows].map(([tribe, rows]) => [tribe, named('job', rows, (row) => figureOf(tribe, row.typeId))]),
  );
  const known: Readonly<Record<NamedKind, ReadonlySet<string>>> = {
    tribe: new Set(tribes.keys()),
    job: new Set(content.jobs.map((row) => row.id)),
    houseType: new Set(content.buildings.map((row) => row.id)),
    good: new Set(content.goods.map((row) => row.id)),
  };
  const has = (allowed: readonly number[] | undefined) => (row: Typed) =>
    allowed?.includes(row.typeId) ?? true;

  const offered = new Map(table.peoples.map((people) => [people.tribe, new Set(people.offers)]));
  const tradesOfTribe = new Map<string, readonly NamedSlug[]>();
  const tradesOf = (slug: string): readonly NamedSlug[] => {
    const offers = offered.get(slug);
    if (offers === undefined) return [];
    let held = tradesOfTribe.get(slug);
    if (held === undefined) {
      held = named(
        'job',
        jobs.filter((job) => offers.has(job.id)),
      );
      tradesOfTribe.set(slug, held);
    }
    return held;
  };
  const bans = new Map<string, Readonly<Record<BanKind, readonly NamedSlug[]>>>();
  const bansOf = (slug: string) => {
    const tribe = tribes.get(slug);
    if (tribe === undefined) return NO_BANS;
    let held = bans.get(slug);
    if (held === undefined) {
      const allowed = tribe.permissions;
      held = {
        profession: named(
          'job',
          jobs.filter((job) => has(allowed?.job)(job) && !armed(job)),
        ),
        houseType: named('houseType', content.buildings.filter(has(allowed?.house))),
        good: named('good', goods.filter(has(allowed?.good))),
      };
      bans.set(slug, held);
    }
    return held;
  };

  const buildings = new Map(content.buildings.map((row) => [row.typeId, row]));
  const buildingBySlug = new Map(content.buildings.map((row) => [row.id, row]));
  const looks = buildingLooks(content);
  const sharedSets = looks.sets.filter((set) => set.nation === undefined).map((set) => set.id);
  const setOf = (tribe: string): string | undefined => {
    const tribeId = tribes.get(tribe)?.typeId;
    return tribeId === undefined ? undefined : looks.setOfTribe(tribeId);
  };
  const houseType = (house: BuildingHouse): HouseType | undefined => {
    const look = looks.resolve(house);
    return 'miss' in look
      ? undefined
      : {
          building: house.houseType,
          look: look.look,
          typeId: look.typeId,
          tribe: look.tribeId,
          record: look.editName,
        };
  };
  /** `look` at `stage`, as a unit names it. */
  const lookHouse = (look: BuildingLookEntry, stage: number): BuildingHouse =>
    houseOf({ houseType: look.houseType, set: look.set, variant: look.variant, stage });
  const buildingSets: BuildingSetChoice[] = looks.sets.map((set) => ({
    id: set.id,
    nation: set.nation === undefined ? undefined : tribeSlugs.get(set.nation),
  }));
  /** The looks of type `typeId` in set `set`, in the pack's order. */
  const pairLooks = (set: string, typeId: number): BuildingLookEntry[] =>
    looks.looksOf(set).filter((look) => look.typeId === typeId);
  /** The look of `typeId` in `set` „Postaw” puts up, at the stage it puts it up at. */
  const placedLook = (set: string, typeId: number): BuildingHouse | undefined => {
    const look = looks.buildDefault(set, typeId) ?? pairLooks(set, typeId)[0];
    if (look === undefined) return undefined;
    const wonder = buildings.get(typeId)?.kind === BUILDING_KIND.wonder;
    return lookHouse(look, wonder ? look.stageLevels.length - 1 : 0);
  };
  const houseIn = (set: string, slug: string): BuildingHouse | undefined => {
    const typeId = buildingBySlug.get(slug)?.typeId;
    return typeId === undefined ? undefined : placedLook(set, typeId);
  };
  const houseOfType = (slug: string, tribe: string): BuildingHouse | undefined => {
    const own = setOf(tribe);
    return [...(own === undefined ? [] : [own]), ...sharedSets]
      .map((set) => houseIn(set, slug))
      .find((found) => found !== undefined);
  };
  /**
   * The house `tribe` raises the building of `house` as. A house of a set every nation shares stays as
   * it is. Any other becomes the look of its type in the tribe's set: the one of the same variant where
   * the set has it, else the one the set builds the type as, at the same stage; undefined where the
   * set has no look of the type or the look lacks the stage.
   */
  const forTribe = (house: BuildingHouse, tribe: string): BuildingHouse | undefined => {
    const from = looks.resolve(house);
    if ('miss' in from) return undefined;
    if (from.nation === undefined) return houseOf(house);
    const set = setOf(tribe);
    if (set === undefined) return undefined;
    const look = variantLook(pairLooks(set, from.typeId), house.variant);
    const stage = houseStage(house);
    return look === undefined || stage >= look.stageLevels.length ? undefined : lookHouse(look, stage);
  };
  const goodSlugs = new Map(content.goods.map((good) => [good.typeId, good.id]));
  const slotsByType = new Map<number, ReadonlyMap<string, number>>();
  const stockSlots = (house: BuildingHouse): ReadonlyMap<string, number> | undefined => {
    const type = houseType(house);
    if (type === undefined) return undefined;
    let slots = slotsByType.get(type.typeId);
    if (slots === undefined) {
      const held = new Map<string, number>();
      for (const [goodType, capacity] of stockSlotsForType(content, type.typeId)) {
        const slug = goodSlugs.get(goodType);
        if (slug !== undefined && capacity > 0) held.set(slug, capacity);
      }
      slots = held;
      slotsByType.set(type.typeId, slots);
    }
    return slots;
  };
  const isHeadquarters: HeadquartersTest = (house) =>
    houseType(house)?.building === systems.HEADQUARTERS_BUILDING_ID;
  const isVehicleHouse: HeadquartersTest = (house) => {
    const type = houseType(house);
    return type !== undefined && buildings.get(type.typeId)?.kind === BUILDING_KIND.vehicle;
  };
  const monsters = monstersOf(content, played, names);
  const heroesOfTribe = (slug: string): readonly NamedSlug[] =>
    heroesOf.get(tribes.get(slug)?.typeId ?? NO_TRIBE) ?? [];
  const offers = new Map<string, IdentityOffers>();
  const offersOf = (slug: string): IdentityOffers => {
    let held = offers.get(slug);
    if (held === undefined) {
      const heroes = heroesOfTribe(slug).flatMap(({ slug: job }) => played.identityOf(job)?.hero ?? []);
      held = identityOffers(table, played, slug, heroes);
      offers.set(slug, held);
    }
    return held;
  };
  return {
    tribes: named('tribe', systems.playableTribes(content)),
    isMonster: monsterTest(content.tribes),
    bansOf,
    tradesOf,
    played,
    jobOf,
    buildingsOf: (slug) => bansOf(slug).houseType,
    isHeadquarters,
    isVehicleHouse,
    houses: {
      headquarters: (tribe) => houseOfType(systems.HEADQUARTERS_BUILDING_ID, tribe),
      forTribe,
    },
    houseType,
    houseTribe(house) {
      const tribe = houseType(house)?.tribe;
      return tribe === undefined ? undefined : tribeSlugs.get(tribe);
    },
    houseNation(house) {
      const look = looks.resolve(house);
      return 'miss' in look || look.nation === undefined ? undefined : tribeSlugs.get(look.nation);
    },
    houseOfType,
    buildingSets,
    typesIn(set) {
      return [...new Set(looks.looksOf(set).map((look) => look.houseType))];
    },
    setsWith(slug) {
      const typeId = buildingBySlug.get(slug)?.typeId;
      return typeId === undefined ? [] : buildingSets.filter((set) => pairLooks(set.id, typeId).length > 0);
    },
    looksOf(house) {
      const typeId = buildingBySlug.get(house.houseType)?.typeId;
      return typeId === undefined
        ? []
        : pairLooks(house.set, typeId).map((look) => ({
            house: lookHouse(look, 0),
            variant: look.variant,
            stages: look.stageLevels.length,
            mapOnly: look.mapOnly,
          }));
    },
    houseIn,
    inSet(house, set) {
      const typeId = buildingBySlug.get(house.houseType)?.typeId;
      if (typeId === undefined) return undefined;
      const pair = pairLooks(set, typeId);
      const look = variantLook(pair, house.variant) ?? pair[0];
      return look === undefined
        ? undefined
        : lookHouse(look, Math.min(houseStage(house), look.stageLevels.length - 1));
    },
    stockSlots,
    hitpoints(house) {
      const type = houseType(house);
      return type === undefined ? undefined : content.buildingLooks[type.look]?.hitpoints;
    },
    upgrades(house) {
      const type = houseType(house);
      return type !== undefined && buildings.get(type.typeId)?.upgradeTarget !== undefined;
    },
    unlimitedStock(house) {
      const type = houseType(house);
      const kind = type === undefined ? undefined : buildings.get(type.typeId)?.kind;
      return kind !== undefined && UNLIMITED_STOCK_KINDS.has(kind) && (stockSlots(house)?.size ?? 0) > 0;
    },
    houseWater(house) {
      const type = houseType(house);
      const building = type === undefined ? undefined : buildings.get(type.typeId);
      if (type === undefined || building === undefined || building.ignoreContinents) return null;
      return { door: content.buildingLooks[type.look]?.footprint?.door ?? null };
    },
    footprint(house, at) {
      const type = houseType(house);
      const building = type === undefined ? undefined : buildings.get(type.typeId);
      if (building === undefined || type === undefined) return null;
      const footprint = content.buildingLooks[type.look]?.footprint;
      const placed = (cells: readonly FootprintCell[]) => cells.map((cell) => offsetNode(at, cell));
      // The game's rule: a well or a hive needs grass under its walls, or under its anchor without them.
      const grass =
        building.buildOnBioPattern !== true ? [] : footprint === undefined ? [at] : placed(footprint.blocked);
      if (footprint === undefined) return { kept: [], walls: [], grass, anchor: at };
      const door = footprint.door === undefined ? {} : { door: offsetNode(at, footprint.door) };
      return { kept: placed(footprint.reserved), walls: placed(footprint.familyBody), grass, ...door };
    },
    linkRules: linkRulesOf(content, jobOf, (house) => {
      const type = houseType(house);
      return type === undefined ? undefined : buildings.get(type.typeId);
    }),
    familyRules: familyRulesOf(content, jobOf),
    // The trades a people takes up, which leave out heroes, animals and vehicles, and the stages a
    // start holds.
    people: named(
      'job',
      content.jobs.filter((job) => jobs.includes(job) || startStages.has(job.id)),
    ),
    heroesOf: heroesOfTribe,
    offersOf,
    lifeStages: jobsOf(LIFE_STAGES).map((slug) => ({ slug, name: names.content('job', slug) })),
    monsters,
    monsterPeoples: monsters.filter(
      (monster, at) => monsters.findIndex((each) => each.tribe === monster.tribe) === at,
    ),
    wonders: wondersOf(content, names),
    body: {
      takes: (job) => systems.mayTakeOwnBody(content.jobs, job),
      // A monster people's pool is its species', which every species of one people shares in the pack.
      pool: (slug) => {
        const tribe = tribes.get(slug)?.typeId ?? NO_TRIBE;
        return systems.unitHitpoints(content, content.species.find((row) => row.tribe === tribe)?.typeId);
      },
    },
    gatherGoods(job) {
      const jobType = content.jobs.find((row) => row.id === job)?.typeId;
      if (jobType === undefined) return [];
      return named(
        'good',
        content.goods.filter((good) => systems.jobCanHarvestGood({ content }, jobType, good.typeId)),
      );
    },
    cargo(vehicle) {
      const type = content.vehicles.find((row) => row.id === vehicle);
      if (type === undefined) return undefined;
      const room = systems.vehicleLineCap(type);
      const carried = new Set(type.cargoGoods);
      const goods = new Set(content.goods.flatMap((good) => (carried.has(good.typeId) ? [good.id] : [])));
      return room === 0 || goods.size === 0 ? undefined : { room, goods };
    },
    experienceTracks: content.jobExperience.flatMap((track) => {
      const job = jobRows.get(track.jobType);
      if (job === undefined) return [];
      const goods = track.goodTypes.flatMap((typeId) => {
        const good = content.goods.find((row) => row.typeId === typeId);
        return good === undefined ? [] : [names.content('good', good.id)];
      });
      return [{ slug: track.id, job: job.id, jobName: names.content('job', job.id), goods }];
    }),
    isHero: (job) => systems.isHeroJob(content, content.jobs.find((row) => row.id === job)?.typeId ?? null),
    crewRules: {
      jobOf,
      vehicle(vehicle) {
        const type = content.vehicles.find((row) => row.id === vehicle);
        if (type === undefined || type.passengerJobs.length === 0) return undefined;
        const admitted = new Set(type.passengerJobs);
        return {
          // Original behavior: the commander's seat stands beside the type's passenger seats.
          seats: type.passengerSlots + COMMANDER_SEATS,
          admits: (job) => {
            const row = content.jobs.find((each) => each.id === job);
            return row !== undefined && admitted.has(row.typeId);
          },
          boarded: systems.isShipVehicle(type),
        };
      },
    },
    goods: named('good', content.goods),
    equipment: equipmentChoices(content, played, named('good', content.goods)),
    name: (kind, slug) => (known[kind].has(slug) ? names.content(kind, slug) : undefined),
    stance: names.stance,
  };
}

/** The monster species of the content, each people's own form before its other forms. */
function monstersOf(
  content: ContentSet,
  played: PeopleIndex,
  names: Pick<SentenceNames, 'content'>,
): Monster[] {
  const tribes = new Map(content.tribes.map((tribe) => [tribe.id, tribe.typeId]));
  const found = played.species.flatMap((species): Monster[] => {
    const pair = played.played({ species }, undefined);
    const typeId = 'miss' in pair ? undefined : tribes.get(pair.tribe);
    if ('miss' in pair || typeId === undefined) return [];
    const form = species === pair.tribe ? {} : { form: names.content('job', pair.job) };
    return [{ species, tribe: pair.tribe, job: pair.job, name: tribeName(typeId), ...form }];
  });
  const ownForm = (monster: Monster): number => (monster.form === undefined ? 0 : 1);
  return found.sort((a, b) => ownForm(a) - ownForm(b));
}

/** The wonders of `content` that a look draws, each with the people of the look's house record: the game
 *  stands a map's wonder as a building of that people, whatever people its owner is. */
function wondersOf(
  content: ContentSet,
  names: Pick<SentenceNames, 'content'>,
): (NamedSlug & { readonly tribe: string })[] {
  const slugs = new Map(content.tribes.map((tribe) => [tribe.typeId, tribe.id]));
  return content.buildings.flatMap((building) => {
    if (building.kind !== BUILDING_KIND.wonder) return [];
    const look = content.buildingLooks.find((row) => row.typeId === building.typeId);
    const tribe = look === undefined ? undefined : slugs.get(look.record.tribeId);
    return tribe === undefined
      ? []
      : [{ slug: building.id, name: names.content('houseType', building.id), tribe }];
  });
}

/**
 * The links' reading of `content`, as the game's start binds a person's home and workplace: a building of
 * kind `home` houses its `homeSize` families, every other building employs its worker posts; a grown
 * person who is no hero may take a home, and a grown man of a trade who is no hero a workplace.
 */
function linkRulesOf(
  content: ContentSet,
  jobOf: JobOf,
  buildingOf: (house: BuildingHouse) => ContentSet['buildings'][number] | undefined,
): LinkRules {
  const jobs = new Map(content.jobs.map((job) => [job.id, job]));
  const slugs = new Map(content.jobs.map((job) => [job.typeId, job.id]));
  return {
    jobOf,
    building(house) {
      const building = buildingOf(house);
      if (building === undefined) return undefined;
      if (building.kind === BUILDING_KIND.home) return { kind: 'home', families: building.homeSize };
      const posts = new Map<string, number>();
      // A post is named as its holders are drawn: a tower's archer post as the class its bow plays.
      for (const worker of withPlayedPosts(content, building).workers) {
        const slug = slugs.get(worker.jobType);
        // The game reads a trade's first post only.
        if (slug !== undefined && !posts.has(slug)) posts.set(slug, worker.count);
      }
      return { kind: 'work', posts };
    },
    person(slug) {
      const job = jobs.get(slug);
      if (job === undefined) return { home: false, work: false };
      const grown = stageOfJob(slug) === undefined && !systems.isHeroJob(content, job.typeId);
      return { home: grown, work: grown && !playsFemale(slug) };
    },
  };
}

/** The family lines' reading of `content`, as the game's start weds and parents its people: by the sex
 *  and age of a trade, and whether it is a soldier's, a hero's or the scout's, who never wed. */
function familyRulesOf(content: ContentSet, jobOf: JobOf): FamilyRules {
  const jobs = new Map(content.jobs.map((job) => [job.id, job.typeId]));
  return {
    jobOf,
    person(slug) {
      const job = jobs.get(slug);
      if (job === undefined) return undefined;
      return {
        female: playsFemale(slug),
        grown: stageOfJob(slug) === undefined,
        fighter: systems.isOnMission(content, job),
      };
    },
  };
}

function equipmentChoices(
  content: ContentSet,
  played: PeopleIndex,
  goods: readonly NamedSlug[],
): EquipmentChoices {
  const classes = new Map<string, EquipClass>();
  for (const good of content.goods) if (good.equip !== undefined) classes.set(good.id, good.equip);
  const jobs = new Map(content.jobs.map((job) => [job.id, job.typeId]));
  const holds: EquipmentHolds = (job, good) => {
    const equip = classes.get(good);
    return equip !== undefined && systems.mayStartWith(content.jobs, job, equip);
  };
  const held = new Map<string, readonly NamedSlug[]>();
  return {
    held(job, slot) {
      const key = `${job}\u0000${slot}`;
      let listed = held.get(key);
      if (listed === undefined) {
        listed = goods.filter((good) => classes.get(good.slug)?.category === slot && holds(job, good.slug));
        held.set(key, listed);
      }
      return listed;
    },
    holds,
    wearer(job) {
      const jobType = jobs.get(job) ?? null;
      if (systems.isHeroJob(content, jobType)) return 'hero';
      return systems.isFighterJob(content, jobType) ? 'fighter' : 'civilian';
    },
    classWeapon(job) {
      const slug = played.identityOf(job)?.weapon;
      return slug === undefined ? undefined : goods.find((good) => good.slug === slug);
    },
  };
}
