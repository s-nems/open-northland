/**
 * `[GfxHouse]` structural values, read from the mod's readable `DataCnmd/budynki12/houses/houses.ini`. The
 * source is multi-valued per tribe and per size level: footprints and hitpoints stay per house record and
 * level, the cost and upgrade chain collapse to one value per typeId.
 */
import type { BuildingFootprint, FootprintCell } from '@open-northland/data';
import type { RuleSection } from '../grammar.js';
import { tallyIds } from '../ir-fields.js';
import { findProps, getStr } from '../props.js';
import { gfxHouseLogicRecords } from './shared.js';

/**
 * The one value each contested building `typeId` collapses to: the lowest `LogicTribeType` (the
 * reference-tribe convention) and, within a tribe, the lowest `sizeIdx` (the base build stage), so the
 * result is independent of file order. `read` runs only for a candidate that outranks the standing
 * winner, and a rejected candidate leaves that winner in place.
 */
class GfxHouseWinners<T> {
  private readonly byTypeId = new Map<
    number,
    { readonly tribeType: number; readonly sizeIdx: number; readonly value: T }
  >();

  offer(typeId: number, tribeType: number, sizeIdx: number, read: () => T | undefined): void {
    const standing = this.byTypeId.get(typeId);
    if (
      standing !== undefined &&
      (standing.tribeType < tribeType || (standing.tribeType === tribeType && standing.sizeIdx <= sizeIdx))
    ) {
      return;
    }
    const value = read();
    if (value === undefined) return;
    this.byTypeId.set(typeId, { tribeType, sizeIdx, value });
  }

  collapse(): Map<number, T> {
    return new Map([...this.byTypeId].map(([typeId, { value }]) => [typeId, value]));
  }
}

/**
 * Pairs each `key` line to its level's `typeId` through the record's own `LogicType <sizeIdx> <typeId>`
 * table, ranking each candidate through `winners`.
 */
function collectGfxHouseWinner<T>(
  sections: readonly RuleSection[],
  key: string,
  winners: GfxHouseWinners<T>,
  readValue: (values: readonly string[]) => T | undefined,
): Map<number, T> {
  for (const { rec, tribeType, typeByLevel } of gfxHouseLogicRecords(sections)) {
    for (const p of findProps(rec, key)) {
      const sizeIdx = Number.parseInt(p.values[0] ?? '', 10);
      if (Number.isNaN(sizeIdx)) continue;
      const typeId = typeByLevel.get(sizeIdx);
      if (typeId === undefined) continue;
      winners.offer(typeId, tribeType, sizeIdx, () => readValue(p.values));
    }
  }
  return winners.collapse();
}

/**
 * Extracts each building's build-material cost, `LogicConstructionGoods <sizeIdx> <good> <good> …`: a
 * flat id list where a repeat encodes quantity (`3 3 26` = 2× stone + pillar), like
 * `goodtypes.productionInputGoods`.
 *
 * The cost is genuinely keyed by `(tribe, typeId)` - viking/frank/byzantine model a home as an upgrade
 * chain, egypt/saracen model the same typeId as a standalone full build - so collapsing to one record
 * per typeId is an approximation.
 */
export function extractConstructionCosts(
  sections: readonly RuleSection[],
): Map<number, { goodType: number; amount: number }[]> {
  // Never rejects a line: an empty goods list is a valid zero cost.
  const winners = new GfxHouseWinners<{ goodType: number; amount: number }[]>();
  return collectGfxHouseWinner(sections, 'LogicConstructionGoods', winners, (values) => {
    const ids = values
      .slice(1)
      .map((v) => Number.parseInt(v, 10))
      .filter((n) => !Number.isNaN(n));
    return tallyIds(ids);
  });
}

/**
 * Extracts each building type's upgrade target from the record's `LogicType <sizeIdx> <typeId>` table:
 * the type at `sizeIdx` upgrades into the type at `sizeIdx + 1`.
 */
export function extractUpgradeTargets(sections: readonly RuleSection[]): Map<number, number> {
  const winners = new GfxHouseWinners<number>();
  for (const { tribeType, typeByLevel } of gfxHouseLogicRecords(sections)) {
    for (const [sizeIdx, typeId] of typeByLevel) {
      const target = typeByLevel.get(sizeIdx + 1);
      if (target === undefined || target === typeId) continue; // top level, or a degenerate self-link
      winners.offer(typeId, tribeType, sizeIdx, () => target);
    }
  }
  return winners.collapse();
}

/**
 * Expands one footprint-area line (`<x> <y> <run>` after any leading level index) into `run` cells from
 * `(x, y)` along +x, the row encoding every `Logic*BlockArea` key uses.
 */
function expandAreaRun(x: number, y: number, run: number): FootprintCell[] {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(run) || run <= 0) return [];
  const cells: FootprintCell[] = [];
  for (let i = 0; i < run; i++) cells.push({ dx: x + i, dy: y });
  return cells;
}

/** Canonical footprint-cell order (ascending y, then x) + exact-duplicate removal, so the emitted IR
 *  is byte-stable regardless of source line order. */
function canonicalCells(cells: Iterable<FootprintCell>): FootprintCell[] {
  const byKey = new Map<string, FootprintCell>();
  for (const c of cells) byKey.set(`${c.dx},${c.dy}`, c);
  return [...byKey.values()].sort((a, b) => a.dy - b.dy || a.dx - b.dx);
}

/** A per-level area key's cells (`<key> <sizeIdx> <x> <y> <run>`) by size level. */
function levelAreaCells(rec: RuleSection, key: string): Map<number, FootprintCell[]> {
  const byLevel = new Map<number, FootprintCell[]>();
  for (const p of findProps(rec, key)) {
    const [sizeIdx, x, y, run] = p.values.map((v) => Number.parseInt(v, 10));
    if (sizeIdx === undefined || Number.isNaN(sizeIdx)) continue;
    const cells = byLevel.get(sizeIdx) ?? [];
    cells.push(...expandAreaRun(x ?? Number.NaN, y ?? Number.NaN, run ?? Number.NaN));
    byLevel.set(sizeIdx, cells);
  }
  return byLevel;
}

/**
 * One house record's ground footprint at each size level of its `LogicType <sizeIdx> <typeId>` table,
 * from four key families: `LogicWalkBlockArea <sizeIdx> <x> <y> <run>`, `LogicDoorPoint <sizeIdx> <x> <y>`,
 * `LogicConstructionWorkArea <sizeIdx> <x> <y> <run>`, and `LogicBuildBlockArea <x> <y> <run>`, which is
 * defined once per record with no level index, so every level gets the same build-exclusion zone.
 */
function recordLevelFootprints(
  rec: RuleSection,
  typeByLevel: ReadonlyMap<number, number>,
): { readonly sizeIdx: number; readonly typeId: number; readonly footprint: BuildingFootprint }[] {
  if (typeByLevel.size === 0) return [];
  const buildZone: FootprintCell[] = [];
  for (const p of findProps(rec, 'LogicBuildBlockArea')) {
    const [x, y, run] = p.values.map((v) => Number.parseInt(v, 10));
    buildZone.push(...expandAreaRun(x ?? Number.NaN, y ?? Number.NaN, run ?? Number.NaN));
  }
  const blockedByLevel = levelAreaCells(rec, 'LogicWalkBlockArea');
  const workByLevel = levelAreaCells(rec, 'LogicConstructionWorkArea');
  const doorByLevel = new Map<number, FootprintCell>();
  for (const p of findProps(rec, 'LogicDoorPoint')) {
    const [sizeIdx, x, y] = p.values.map((v) => Number.parseInt(v, 10));
    if (sizeIdx === undefined || Number.isNaN(sizeIdx)) continue;
    if (x === undefined || y === undefined || Number.isNaN(x) || Number.isNaN(y)) continue;
    if (!doorByLevel.has(sizeIdx)) doorByLevel.set(sizeIdx, { dx: x, dy: y });
  }

  const familyBody = canonicalCells([...blockedByLevel.values()].flat());
  const reserved = canonicalCells([...familyBody, ...buildZone]);
  // An all-empty footprint would look footprinted yet validate every placement, so gate on the
  // expanded cells rather than on the raw line or level count.
  if (reserved.length === 0) return [];

  return [...typeByLevel].map(([sizeIdx, typeId]) => ({
    sizeIdx,
    typeId,
    footprint: {
      blocked: canonicalCells(blockedByLevel.get(sizeIdx) ?? []),
      familyBody,
      reserved,
      door: doorByLevel.get(sizeIdx),
      workArea: canonicalCells(workByLevel.get(sizeIdx) ?? []),
    },
  }));
}

/** A `logichitpoints <sizeIdx> <value>` line's level and positive value; undefined for a malformed or
 *  non-positive line, which never wins a level. */
function hitpointsLine(values: readonly string[]): { sizeIdx: number; hitpoints: number } | undefined {
  const sizeIdx = Number.parseInt(values[0] ?? '', 10);
  const hitpoints = Number.parseInt(values[1] ?? '', 10);
  if (Number.isNaN(sizeIdx) || Number.isNaN(hitpoints) || hitpoints <= 0) return undefined;
  return { sizeIdx, hitpoints };
}

/** One named house record's own footprint and max hitpoints for one building type, by size level. */
export interface HouseRecordLevels {
  readonly tribe: number;
  readonly editName: string;
  readonly typeId: number;
  readonly footprints: ReadonlyMap<number, BuildingFootprint>;
  readonly hitpoints: ReadonlyMap<number, number>;
}

/**
 * Extracts every named house record's own footprint and hitpoints per building type and size level, one
 * entry per `(tribe, EditName, typeId)`. The first record of a repeated name and the first valid
 * `logichitpoints` line of a level win, as the per-tribe tables rank them. The family body and reserved
 * zone are the record's own, not widened over an upgrade chain.
 */
export function extractHouseRecordLevels(sections: readonly RuleSection[]): HouseRecordLevels[] {
  const out = new Map<
    string,
    {
      tribe: number;
      editName: string;
      typeId: number;
      footprints: Map<number, BuildingFootprint>;
      hitpoints: Map<number, number>;
    }
  >();
  const entry = (tribe: number, editName: string, typeId: number) => {
    const key = `${tribe}\u0000${editName}\u0000${typeId}`;
    let found = out.get(key);
    if (found === undefined) {
      found = { tribe, editName, typeId, footprints: new Map(), hitpoints: new Map() };
      out.set(key, found);
    }
    return found;
  };
  for (const { rec, tribeType, typeByLevel } of gfxHouseLogicRecords(sections)) {
    const editName = getStr(rec, 'EditName');
    if (editName === undefined || !Number.isFinite(tribeType)) continue;
    for (const { sizeIdx, typeId, footprint } of recordLevelFootprints(rec, typeByLevel)) {
      const { footprints } = entry(tribeType, editName, typeId);
      if (!footprints.has(sizeIdx)) footprints.set(sizeIdx, footprint);
    }
    for (const p of findProps(rec, 'logichitpoints')) {
      const line = hitpointsLine(p.values);
      const typeId = line === undefined ? undefined : typeByLevel.get(line.sizeIdx);
      if (line === undefined || typeId === undefined) continue;
      const { hitpoints } = entry(tribeType, editName, typeId);
      if (!hitpoints.has(line.sizeIdx)) hitpoints.set(line.sizeIdx, line.hitpoints);
    }
  }
  return [...out.values()];
}

/** `footprint` with its family body and reserved zone widened by those of `others`, as an upgrade chain
 *  reserves the ground every member grows into. */
export function widenFootprint(
  footprint: BuildingFootprint,
  others: readonly BuildingFootprint[],
): BuildingFootprint {
  const members = [footprint, ...others];
  return {
    ...footprint,
    familyBody: canonicalCells(members.flatMap((m) => m.familyBody)),
    reserved: canonicalCells(members.flatMap((m) => m.reserved)),
  };
}

/** Each chained typeId → every typeId of its upgrade chain, bottom level first. */
export function upgradeChains(upgradeTargets: ReadonlyMap<number, number>): Map<number, readonly number[]> {
  const targets = new Set(upgradeTargets.values());
  const chainOf = new Map<number, readonly number[]>();
  for (const bottom of upgradeTargets.keys()) {
    if (targets.has(bottom)) continue;
    const chain = [bottom];
    for (let at = upgradeTargets.get(bottom); at !== undefined && !chain.includes(at); ) {
      chain.push(at);
      at = upgradeTargets.get(at);
    }
    for (const member of chain) chainOf.set(member, chain);
  }
  return chainOf;
}
