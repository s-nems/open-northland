import { type AuthoredJoinRows, contentJoins } from '@open-northland/data';
import { ScriptNotLowered } from './refusal.js';

/** The content rows a script document's names are lowered through: the rows the content joins read,
 *  and the experience tracks. */
export type LoweringRows = AuthoredJoinRows & {
  readonly jobExperience?: readonly { readonly typeId?: number; readonly id?: string }[];
};

/** Every table the lowering reads, so a table it gains is a compile error here. */
const LOWERING_TABLES: Readonly<Record<keyof LoweringRows, true>> = {
  buildingBobs: true,
  buildingFlagPoints: true,
  buildings: true,
  jobs: true,
  tribes: true,
  goods: true,
  landscapeGfx: true,
  vehicles: true,
  animals: true,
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

/** The type id each kind of name lowers to; each throws for a name the content has no record for. */
export interface LoweringNames {
  /** A civilization or monster, as a seat, a permission or a placed unit names one. */
  seatTribe(name: string, where: string): number;
  /** A civilization, monster or living animal species, as a created creature names one. */
  tribe(name: string, where: string): number;
  job(name: string, where: string): number;
  good(name: string, where: string): number;
  houseType(name: string, where: string): number;
  vehicleType(name: string, where: string): number;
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
    vehicleType: known((name) => joins.vehicleType(name)),
    experienceTrack: known((name) => tracks.get(name)),
  };
}
