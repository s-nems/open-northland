import type { CustomGraphic } from '@open-northland/data';
import type { ContentIr } from '../ir/rows.js';

/** One base graphic a custom people's own `.bmd` file may replace. */
export interface CustomGraphicSource {
  /** The base file's name without its folders, with its `.bmd` extension. */
  readonly file: string;
  /** Whether the file is a shadow silhouette, which carries no palette. */
  readonly shadow: boolean;
}

/** The `.bmd` path a custom graphic compiles and serves under. */
export function customGraphicPath(asset: string): string {
  return `custom/${asset}.bmd`;
}

/** Whether `bmd` names an imported custom graphic. */
export function isCustomGraphicPath(bmd: string): boolean {
  return bmd.startsWith('custom/');
}

/** The lower-case file name of a `.bmd` path without its folders. */
export function bmdFileName(bmd: string): string {
  return bmd.slice(bmd.lastIndexOf('/') + 1).replace(/\.bmd$/i, '');
}

/** Whether `bmd` names the base graphic whose file name is `source`. */
export function matchesGraphicSource(bmd: string, source: string): boolean {
  return bmdFileName(bmd).toLowerCase() === bmdFileName(source).toLowerCase();
}

/** Whether a building row body's `.bmd` matches `graphic.source`. */
export function isCustomGraphicFor(graphic: CustomGraphic, bmd: string): boolean {
  return matchesGraphicSource(bmd, graphic.source);
}

/**
 * The base people's settler graphics, by base file name: every body, head and shadow bob set its
 * `[jobbasegraphics]` rows name. A file named as both a body and a shadow is a body.
 */
export function settlerGraphicSources(ir: ContentIr, baseSlug: string): CustomGraphicSource[] {
  const baseTypeId = ir.tribes?.find((row) => row.id === baseSlug)?.typeId;
  if (baseTypeId === undefined) return [];
  const sources = new Map<string, CustomGraphicSource>();
  const add = (bmd: string | undefined, shadow: boolean): void => {
    if (bmd === undefined || bmd.trim() === '') return;
    const name = bmdFileName(bmd);
    const key = name.toLowerCase();
    const known = sources.get(key);
    if (known === undefined) sources.set(key, { file: `${name}.bmd`, shadow });
    else if (!shadow && known.shadow) sources.set(key, { file: known.file, shadow: false });
  };
  for (const row of ir.jobGraphics ?? []) {
    if (row.tribe !== baseTypeId) continue;
    add(row.body, false);
    for (const head of row.heads) add(head, false);
    add(row.shadowBody, true);
  }
  return [...sources.values()];
}

/** One base job's settler-art slot: its body, its distinct head looks and its shadow. */
export interface SettlerArtSlot {
  readonly job: number;
  readonly body: CustomGraphicSource;
  readonly heads: readonly CustomGraphicSource[];
  readonly shadow: CustomGraphicSource | null;
}

const graphicSource = (bmd: string, shadow: boolean): CustomGraphicSource => ({
  file: `${bmdFileName(bmd)}.bmd`,
  shadow,
});

/** The settler-art slots a people's base job graphics define, sorted by job id. */
export function settlerArtSlots(ir: ContentIr, baseSlug: string): SettlerArtSlot[] {
  const baseTypeId = ir.tribes?.find((row) => row.id === baseSlug)?.typeId;
  if (baseTypeId === undefined) return [];
  const slots = new Map<number, SettlerArtSlot>();
  for (const row of ir.jobGraphics ?? []) {
    if (row.tribe !== baseTypeId || slots.has(row.job)) continue;
    const heads: CustomGraphicSource[] = [];
    const seenHeads = new Set<string>();
    for (const head of row.heads) {
      const source = graphicSource(head, false);
      const key = source.file.toLowerCase();
      if (seenHeads.has(key)) continue;
      seenHeads.add(key);
      heads.push(source);
    }
    slots.set(row.job, {
      job: row.job,
      body: graphicSource(row.body, false),
      heads,
      shadow: row.shadowBody === undefined ? null : graphicSource(row.shadowBody, true),
    });
  }
  return [...slots.values()].sort((a, b) => a.job - b.job);
}

/** The building set order a people's building looks are taken from, its own set first. */
function sourceSets(ir: ContentIr, baseSlug: string): readonly string[] {
  const source = ir.tribes?.find((row) => row.id === baseSlug);
  if (source === undefined) return [];
  const sets: string[] = [];
  if (source.buildingSet !== undefined) sets.push(source.buildingSet);
  for (const set of ir.buildingSets ?? []) {
    if (set.nation === source.typeId && !sets.includes(set.id)) sets.push(set.id);
  }
  for (const set of ir.buildingSets ?? []) {
    if (set.nation === undefined && !sets.includes(set.id)) sets.push(set.id);
  }
  if (sets.length === 0) for (const set of ir.buildingSets ?? []) sets.push(set.id);
  return sets;
}

/**
 * The base building graphic a custom building of `typeId` replaces: the base people's look of the
 * type and the body `.bmd` of that record, or null when the content has no such building.
 */
export function buildingGraphicSource(
  ir: ContentIr,
  baseSlug: string,
  typeId: number,
): CustomGraphicSource | null {
  const sets = new Set(sourceSets(ir, baseSlug));
  const look =
    (ir.buildingLooks ?? []).find(
      (row) =>
        row.typeId === typeId && row.mapOnly !== true && sets.has(row.set) && row.variant === undefined,
    ) ??
    (ir.buildingLooks ?? []).find(
      (row) => row.typeId === typeId && row.mapOnly !== true && sets.has(row.set),
    );
  if (look === undefined) return null;
  const body = (ir.buildingBobs ?? []).find(
    (row) =>
      row.tribeId === look.record.tribeId &&
      row.typeId === typeId &&
      row.editName === look.record.editName &&
      !isCustomGraphicPath(row.bmd),
  );
  return body === undefined ? null : { file: `${bmdFileName(body.bmd)}.bmd`, shadow: false };
}
