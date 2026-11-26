import { type AuthoredJoinRows, contentJoins } from '../../content-joins.js';
import { ScriptNotLowered } from './refusal.js';

/** The content rows a script document's names are lowered through: the rows the content joins read,
 *  and the experience tracks. */
export type LoweringRows = AuthoredJoinRows & {
  readonly jobExperience?: readonly { readonly typeId?: number; readonly id?: string }[];
};

/** The type id each kind of name lowers to; each throws for a name the content has no record for. */
export interface LoweringNames {
  /** A civilization or monster, as a seat, a permission or a placed unit names one. */
  seatTribe(name: string, where: string): number;
  /** A civilization, monster or living animal species, as a created creature names one. */
  tribe(name: string, where: string): number;
  job(name: string, where: string): number;
  good(name: string, where: string): number;
  houseType(name: string, where: string): number;
  experienceTrack(name: string, where: string): number;
}

/** The names of `rows`, joined as the importer joined them when it wrote the slugs. */
export function loweringNames(rows: LoweringRows): LoweringNames {
  const joins = contentJoins(rows);
  const tracks = new Map<string, number>();
  for (const { typeId, id } of rows.jobExperience ?? []) {
    if (typeId !== undefined && id !== undefined && !tracks.has(id)) tracks.set(id, typeId);
  }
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
    job: known((name) => joins.job(name)),
    good: known((name) => joins.good(name)),
    houseType: known((name) => joins.buildingType(name)),
    experienceTrack: known((name) => tracks.get(name)),
  };
}
