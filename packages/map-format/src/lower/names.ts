import {
  type AuthoredJoinRows,
  type BuildingIdentity,
  type BuildingLookRows,
  buildingLooks,
  contentJoins,
  type Figure,
  type PeopleRows,
  type PersonIdentity,
  type PlayedPair,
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
  animals: true,
  weapons: true,
  jobExperience: true,
};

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

/** The tribe and job, by their slugs, a figure is placed as: a soldier's job is his profession's, and
 *  the weapon good that arms him is named apart. */
export interface LoweredFigure extends PlayedPair {
  readonly weapon?: string;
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
  /** The slug of the job of `identity`'s profession, of whatever people; a soldier's weapon is no part
   *  of it. */
  identity(identity: PersonIdentity, where: string): string;
  /** The type id of the job of slug `name`. */
  job(name: string, where: string): number;
  good(name: string, where: string): number;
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

/** The names of `rows`, joined as the importer joined them when it wrote the slugs. */
export function loweringNames(rows: LoweringRows): LoweringNames {
  const joins = contentJoins(rows);
  const looks = buildingLooks(rows);
  const people = peopleIndex(peopleTable(rows));
  const tracks = new Map<string, number>();
  for (const { typeId, id } of rows.jobExperience ?? []) {
    if (typeId !== undefined && id !== undefined && !tracks.has(id)) tracks.set(id, typeId);
  }
  /** `pair` with a soldier's weapon named apart from his profession's job. */
  const armedApart = (pair: PlayedPair, figure: Figure): LoweredFigure => {
    if ('species' in figure || figure.profession !== SOLDIER_PROFESSION || figure.weapon === undefined)
      return pair;
    const job = people.jobOf(unarmed(figure), pair.tribe);
    return job === undefined ? pair : { tribe: pair.tribe, job, weapon: figure.weapon };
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
    tribe: known((name) => joins.tribe(name) ?? joins.species(name)),
    figure(figure, seatTribe, where) {
      const played = people.played(figure, seatTribe);
      if (!('miss' in played)) return armedApart(played, figure);
      // The loader's check refuses him on any map but a converted original, whose settler the world
      // build placed by his tribe and job alone.
      if (played.miss === 'unoffered' && !('species' in figure)) {
        const job = people.jobOf(figure, played.tribe);
        if (job !== undefined) return armedApart({ tribe: played.tribe, job }, figure);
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
    job: known((name) => joins.job(name)),
    good: known((name) => joins.good(name)),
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
