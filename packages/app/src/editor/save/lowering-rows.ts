import type { LoweringRows } from '@open-northland/data/map-format';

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

/** The tables of `ir` a script lowers through and no other, which is what the save worker is sent
 *  of the content. */
export function loweringRowsOf(ir: LoweringRows): LoweringRows {
  const rows: { -readonly [Table in keyof LoweringRows]: LoweringRows[Table] } = {};
  const take = <Table extends keyof LoweringRows>(table: Table): void => {
    if (ir[table] !== undefined) rows[table] = ir[table];
  };
  for (const table of Object.keys(LOWERING_TABLES) as (keyof LoweringRows)[]) take(table);
  return rows;
}
