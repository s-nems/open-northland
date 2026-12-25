import {
  type AuthoredJoinRows,
  type BuildingIdentity,
  type BuildingLookRows,
  buildingLooks,
  CIVILIAN_PROFESSION,
  contentJoins,
  FEMALE_SEX,
  type Figure,
  HERO_PROFESSION,
  type PeopleRows,
  type PersonIdentity,
  type PersonStage,
  type PlayedPair,
  PROFESSION_JOBS,
  peopleIndex,
  peopleTable,
  type ResolvedBuilding,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { ScriptNotLowered } from './refusal.js';

/** The content rows a script document's names are lowered through: the rows the content joins, the
 *  building looks and the people table read, and the experience tracks. */
export type LoweringRows = JoinedLanes<AuthoredJoinRows, PeopleRows> &
  Pick<BuildingLookRows, 'buildingSets' | 'buildingLooks'> & {
    readonly jobExperience?: readonly { readonly typeId?: number; readonly id?: string }[];
  };

/** The lanes of two row views, a lane both read as rows that hold the fields of both. */
type JoinedLanes<A, B> = {
  readonly [Lane in keyof A | keyof B]?: readonly (RowOf<A, Lane> & RowOf<B, Lane>)[];
};
type RowOf<Rows, Lane> = Lane extends keyof Rows
  ? NonNullable<Rows[Lane]> extends readonly (infer Row)[]
    ? Row
    : unknown
  : unknown;

/** Every table the lowering reads, so a table it gains is a compile error here. */
const LOWERING_TABLES: Readonly<Record<keyof LoweringRows, true>> = {
  buildingBobs: true,
  buildingSets: true,
  buildingLooks: true,
  buildings: true,
  jobs: true,
  tribes: true,
  goods: true,
  landscapeGfx: true,
  vehicles: true,
  heroes: true,
  species: true,
  animals: true,
  weapons: true,
  jobExperience: true,
};

/** `rows` with a map's custom items added: each item as a good row, and a weapon item's copied
 *  weapon rows under a new per-tribe type id so a soldier figure naming it lowers to its class. */
export function withCustomItemRows(
  rows: LoweringRows,
  items: readonly { readonly id: string; readonly typeId: number; readonly base: string }[] | undefined,
): LoweringRows {
  if (items === undefined || items.length === 0) return rows;
  const goods = [...(rows.goods ?? [])];
  const weapons = [...(rows.weapons ?? [])];
  for (const item of items) {
    const base = goods.find((good) => good.id === item.base);
    if (!goods.some((good) => good.id === item.id)) goods.push({ typeId: item.typeId, id: item.id });
    if (base?.typeId === undefined) continue;
    for (const weapon of rows.weapons ?? []) {
      if (weapon.goodType !== base.typeId) continue;
      if (
        weapons.some(
          (each) =>
            each.goodType === item.typeId &&
            each.tribeType === weapon.tribeType &&
            each.jobType === weapon.jobType,
        )
      )
        continue;
      weapons.push({ ...weapon, goodType: item.typeId });
    }
  }
  return { ...rows, goods, weapons };
}

/** The tables of `ir` a script lowers through and no other: all a worker that lowers needs of the
 *  content. */
export function loweringRowsOf(ir: LoweringRows): LoweringRows {
  const rows: { -readonly [Table in keyof LoweringRows]: LoweringRows[Table] } = {};
  const take = <Table extends keyof LoweringRows>(table: Table): void => {
    if (ir[table] !== undefined) rows[table] = ir[table];
  };
  for (const table of Object.keys(LOWERING_TABLES) as (keyof LoweringRows)[]) take(table);
  return rows;
}

/** The tribe and job, by their slugs, a figure is placed as: a person's job is his profession's, and the
 *  weapon good that arms a soldier, a civilian's stage of life, a woman's sex and the hero a person of the
 *  hero profession is are named apart. A monster's job is the one its species is played as, which the
 *  original names it by, with the species beside it. */
export interface LoweredFigure extends PlayedPair {
  readonly weapon?: string;
  readonly stage?: PersonStage;
  readonly female?: true;
  readonly hero?: string;
  readonly species?: string;
}

/** The type id each kind of name lowers to; each throws for a name the content has no record for. */
export interface LoweringNames {
  /** A civilization or monster, as a seat, a permission or a placed unit names one. */
  seatTribe(name: string, where: string): number;
  /** A civilization, monster or living animal species, as a created creature names one. */
  tribe(name: string, where: string): number;
  /** The {@link LoweredFigure} of `figure` on a seat of people `seatTribe`, a person his people does not
   *  offer as a ban names him: throws for a figure that names no people on a seat without one, as for
   *  an id that names nothing. */
  figure(figure: Figure, seatTribe: string | undefined, where: string): LoweredFigure;
  /** The slug of the job of `identity`, of whatever people: its profession's at its stage and sex or as
   *  its hero, a soldier's weapon no part of it. */
  identity(identity: PersonIdentity, where: string): string;
  /** The slug of the job a person of `identity`'s profession holds, of whatever people: without a
   *  soldier's weapon, a stage, a sex or a hero. */
  professionJob(identity: PersonIdentity, where: string): string;
  /** The type id of the job of slug `name`. */
  job(name: string, where: string): number;
  good(name: string, where: string): number;
  /** The `heroes[].typeId` of the hero of name `name`. */
  hero(name: string, where: string): number;
  /** The `species[].typeId` of the monster species of name `name`. */
  monster(name: string, where: string): number;
  houseType(name: string, where: string): number;
  vehicleType(name: string, where: string): number;
  /** The look a building's identity names exactly, with the record level of its stage. */
  building(identity: BuildingIdentity, where: string): ResolvedBuilding;
  experienceTrack(name: string, where: string): number;
}

/** `identity` without its weapon. */
function unarmed(identity: PersonIdentity): PersonIdentity {
  const { weapon: _weapon, ...rest } = identity;
  return rest;
}

/** `identity` as its profession alone: without a soldier's weapon, a stage, a sex or a hero. */
function professionAlone(identity: PersonIdentity): PersonIdentity {
  const { stage: _stage, sex: _sex, hero: _hero, ...rest } = unarmed(identity);
  return rest;
}

/** The names of `rows`, joined as the importer joined them when it wrote the slugs. */
export function loweringNames(rows: LoweringRows): LoweringNames {
  const joins = contentJoins(rows);
  const looks = buildingLooks(rows);
  const people = peopleIndex(peopleTable(rows));
  const tracks = new Map<string, number>();
  for (const { typeId, id } of rows.jobExperience ?? []) {
    if (typeId !== undefined && id !== undefined && !tracks.has(id)) tracks.set(id, typeId);
  }
  /** The job of `identity`'s profession; the hero profession's is the job its table names, which no
   *  hero's own name reaches. */
  const professionJobOf = (identity: PersonIdentity, tribe?: string): string | undefined =>
    identity.profession === HERO_PROFESSION
      ? PROFESSION_JOBS[HERO_PROFESSION]
      : people.jobOf(professionAlone(identity), tribe);
  /** `pair` as the job of the figure's profession, with a soldier's weapon, a civilian's stage, a woman's
   *  sex and a hero named apart. */
  const apart = (pair: PlayedPair, figure: Figure): LoweredFigure => {
    if ('species' in figure) return { ...pair, species: figure.species };
    const armed = figure.profession === SOLDIER_PROFESSION && figure.weapon !== undefined;
    const civilian = figure.profession === CIVILIAN_PROFESSION;
    const hero = figure.profession === HERO_PROFESSION ? figure.hero : undefined;
    const { stage, sex } = figure;
    if (!armed && hero === undefined && !(civilian && (stage !== undefined || sex !== undefined)))
      return pair;
    const job = professionJobOf(figure, pair.tribe);
    if (job === undefined) return pair;
    return {
      tribe: pair.tribe,
      job,
      ...(armed && figure.weapon !== undefined ? { weapon: figure.weapon } : {}),
      ...(civilian && stage !== undefined ? { stage } : {}),
      ...(civilian && sex === FEMALE_SEX ? { female: true } : {}),
      ...(hero === undefined ? {} : { hero }),
    };
  };
  const known =
    (join: (name: string) => number | undefined) =>
    (name: string, where: string): number => {
      const typeId = join(name);
      if (typeId === undefined) throw new ScriptNotLowered('unknownName', `${where} (${name})`);
      return typeId;
    };
  return {
    seatTribe: known((name) => joins.tribe(name)),
    tribe: known((name) => joins.tribe(name) ?? joins.animal(name)),
    figure(figure, seatTribe, where) {
      const played = people.played(figure, seatTribe);
      if (!('miss' in played)) return apart(played, figure);
      // The loader's check refuses him on any map but a converted original, whose settler the world
      // build placed by his tribe and job alone.
      if (played.miss === 'unoffered' && !('species' in figure)) {
        const job = people.jobOf(figure, played.tribe);
        if (job !== undefined) return apart({ tribe: played.tribe, job }, figure);
      }
      throw new ScriptNotLowered(
        played.miss === 'noTribe' ? 'danglingReference' : 'unknownName',
        `${where} (${played.miss})`,
      );
    },
    identity(identity, where) {
      const job = people.jobOf(unarmed(identity));
      if (job === undefined) throw new ScriptNotLowered('unknownName', `${where} (${identity.profession})`);
      return job;
    },
    professionJob(identity, where) {
      const job = professionJobOf(identity);
      if (job === undefined) throw new ScriptNotLowered('unknownName', `${where} (${identity.profession})`);
      return job;
    },
    job: known((name) => joins.job(name)),
    good: known((name) => joins.good(name)),
    hero: known((name) => joins.hero(name)),
    monster: known((name) => joins.monster(name)),
    houseType: known((name) => joins.buildingType(name)),
    vehicleType: known((name) => joins.vehicleType(name)),
    building(identity, where) {
      const look = looks.resolve(identity);
      if ('miss' in look) throw new ScriptNotLowered('unknownBuilding', `${where} (${look.miss})`);
      return look;
    },
    experienceTrack: known((name) => tracks.get(name)),
  };
}
