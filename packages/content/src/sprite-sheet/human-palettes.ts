import { type BobAtlasSet, HumanPalettes } from '@open-northland/data';
import { type CharacterPalette, HumanPaletteBook, HumanPaletteLut } from '@open-northland/render';
import type { ContentIr } from '../ir/rows.js';
import { DEFAULT_PALETTE, lookFrom } from '../settler-gfx/index.js';

/** The IR's `humanPalettes` lane made ready to compose, or undefined when the lane is absent, invalid or
 *  carries no player recipes. */
export function humanPaletteBook(ir: ContentIr | null): HumanPaletteBook | undefined {
  const lane = HumanPalettes.safeParse(ir?.humanPalettes);
  if (!lane.success) return undefined;
  const book = new HumanPaletteBook(lane.data, DEFAULT_PALETTE, parentJobs(ir), ownLookJobs(ir));
  return book.composable ? book : undefined;
}

/** The jobs each tribe authors its own `[jobbasegraphics]` look for. */
function ownLookJobs(ir: ContentIr | null): ReadonlyMap<number, ReadonlySet<number>> {
  const looks = new Map<number, Set<number>>();
  for (const row of ir?.jobGraphics ?? []) {
    let jobs = looks.get(row.tribe);
    if (jobs === undefined) {
      jobs = new Set();
      looks.set(row.tribe, jobs);
    }
    jobs.add(row.job);
  }
  return looks;
}

/** Each job's `jobtypes.ini` base job, where it has one. */
function parentJobs(ir: ContentIr | null): ReadonlyMap<number, number> {
  const parents = new Map<number, number>();
  for (const job of ir?.jobs ?? []) {
    if (typeof job.typeId === 'number' && typeof job.baseJob === 'number' && job.baseJob > 0) {
      parents.set(job.typeId, job.baseJob);
    }
  }
  return parents;
}

/** Headroom over the served paletted stems: a development hot reload registers a stem's palette
 *  again, and each registration takes a row. */
const RECOLOUR_ROW_HEADROOM = 1.25;

/** The LUT rows the served pack's recoloured stems need, one a stem, with {@link RECOLOUR_ROW_HEADROOM}. */
export function recolourRows(set: BobAtlasSet | null): number {
  let stems = 0;
  for (const entry of Object.values(set?.stems ?? {})) if (entry.palette !== undefined) stems++;
  return Math.ceil(stems * RECOLOUR_ROW_HEADROOM);
}

/** The human palette LUT the world draws every indexed human through, over {@link humanPaletteBook},
 *  with `fixedRows` rows for the recoloured stems ({@link recolourRows}). */
export function humanPaletteLut(ir: ContentIr | null, fixedRows: number): HumanPaletteLut | undefined {
  const book = humanPaletteBook(ir);
  return book === undefined
    ? undefined
    : new HumanPaletteLut(
        book,
        { tierByGood: armorTiersByGood(ir), soldierJobs: soldierJobs(ir) },
        undefined,
        fixedRows,
      );
}

/** The palettes of `tribe`'s first `[jobbasegraphics]` look drawn on `bodyBmd`, for a viewer that shows a
 *  body without a job; the fallback base alone when no record names it. */
export function bodyCharacterPalette(ir: ContentIr | null, tribe: number, bodyBmd: string): CharacterPalette {
  for (const row of ir?.jobGraphics ?? []) {
    if (row.tribe !== tribe) continue;
    const look = lookFrom(row);
    if (look.bodyBmd === bodyBmd) return look.palette;
  }
  return { body: DEFAULT_PALETTE, head: DEFAULT_PALETTE, random: [] };
}

/** `jobtypes.ini` ids naming a soldier class, the sim's soldier role rule. */
const SOLDIER_JOB_PREFIX = 'soldier';

/** The jobs whose humans apply an armor recipe, tier 0 when they wear none. */
function soldierJobs(ir: ContentIr | null): ReadonlySet<number> {
  const jobs = new Set<number>();
  for (const job of ir?.jobs ?? []) {
    if (typeof job.typeId === 'number' && job.id?.startsWith(SOLDIER_JOB_PREFIX) === true)
      jobs.add(job.typeId);
  }
  return jobs;
}

/** The worn-armor recolor join: armor `goodType` → its `typeId` (the `TArmorType` tier, the index of its
 *  `human_armor_NNN` recipe). Empty for synthetic content (no `armor` lane), which adds no armor recipe. */
function armorTiersByGood(ir: ContentIr | null): ReadonlyMap<number, number> {
  const byGood = new Map<number, number>();
  for (const record of ir?.armor ?? []) {
    if (typeof record.goodType !== 'number' || typeof record.typeId !== 'number') continue;
    if (!byGood.has(record.goodType)) byGood.set(record.goodType, record.typeId);
  }
  return byGood;
}
