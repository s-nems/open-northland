import { type ContentSet, defaultLook } from '@open-northland/data';
import { bobKey } from '@open-northland/render';
import type { BuildingBobRow, BuildingDoorRow, ContentIr } from '../ir/rows.js';
import { type LookSource, pageOf } from './look-art.js';

const recordLevelKey = (row: BuildingBobRow | BuildingDoorRow): string =>
  `${row.tribeId}|${row.typeId}|${row.level}|${row.bmd}|${row.paletteName}|${row.editName ?? ''}`;

const artKey = (row: BuildingBobRow | BuildingDoorRow, bob: number): string =>
  `${row.bmd}|${row.paletteName}|${bob}`;

/**
 * The open doors of the records the default look of each `(set, typeId)` pair draws from, keyed by body.
 * Approximation: only those records' door rows are taken, the ones checked against drawn door art; a
 * variant look opens a door where it shares such a body. A variant record's own door row would land on
 * every look sharing its body, and most name a frame the variant's page does not hold as a door.
 */
export function lookDoors(
  content: Pick<ContentSet, 'buildingLooks'>,
  sources: readonly (LookSource | undefined)[],
  ir: ContentIr | null,
): Record<string, number> {
  const pairs = new Map<string, { readonly id: number; readonly mapOnly?: boolean | undefined }[]>();
  for (const [id, look] of content.buildingLooks.entries()) {
    const key = `${look.set}\u0000${look.typeId}`;
    pairs.set(key, [...(pairs.get(key) ?? []), { id, mapOnly: look.mapOnly }]);
  }
  const records = new Set<string>();
  for (const pair of pairs.values()) {
    const look = defaultLook(pair);
    const source = look === undefined ? undefined : sources[look.id];
    if (source !== undefined) records.add(`${source.record.tribeId}|${source.record.editName}`);
  }
  const ofRecords = <T extends { tribeId: number; editName?: string | undefined }>(
    rows: readonly T[] | undefined,
  ): T[] => (rows ?? []).filter((row) => records.has(`${row.tribeId}|${row.editName ?? ''}`));
  return doorBobsByBody(ofRecords(ir?.buildingBobs), ofRecords(ir?.buildingDoors));
}

/**
 * The open-door bob of each finished body that has one, keyed by the body's {@link bobKey}: a door row
 * belongs to the body its own `[GfxHouse]` record draws at the same level and palette, so whichever body
 * a building resolves to brings its own door.
 *
 * The pack authors real door art for the viking houses only: most rows of the other tribes repeat a
 * viking bob id against their own `.bmd`, where the frame is missing or empty and so draws nothing.
 * Two guards keep such a row from drawing wrong art where its id does exist: a door bob that is a body
 * of the same art is no door, and a body two records claim with different doors gets none.
 */
export function doorBobsByBody(
  bodies: readonly BuildingBobRow[],
  doors: readonly BuildingDoorRow[],
): Record<string, number> {
  const bodyBobs = new Map<string, number>();
  const bodyArt = new Set<string>();
  for (const body of bodies) {
    bodyBobs.set(recordLevelKey(body), body.bobId);
    bodyArt.add(artKey(body, body.bobId));
  }
  const out: Record<string, number> = {};
  const contested = new Set<string>();
  for (const door of doors) {
    const body = bodyBobs.get(recordLevelKey(door));
    if (body === undefined || bodyArt.has(artKey(door, door.bobId))) continue;
    const page = pageOf(door);
    const key = bobKey(page === null ? { bob: body } : { bob: body, layer: page });
    if (out[key] !== undefined && out[key] !== door.bobId) contested.add(key);
    out[key] = door.bobId;
  }
  for (const key of contested) delete out[key];
  return out;
}
