import type { HolyFireBinding, HolyFireLookup } from '@open-northland/render';
import { HOLY_FIRE_EFFECT_NAME } from '../ir/joins.js';
import type { ContentIr } from '../ir/rows.js';
import type { LookSource } from './look-art.js';

/**
 * Each look's holy-fire points per stage, from its house record's rows at the stage's record level. A
 * prayer site's fire is perpetual.
 */
export function holyFireLookup(
  ir: ContentIr | null,
  sources: readonly (LookSource | undefined)[],
): HolyFireLookup {
  const prayerSites = new Set<number>();
  for (const b of ir?.buildings ?? []) {
    if (b.prayerSite !== undefined && b.typeId !== undefined) prayerSites.add(b.typeId);
  }
  const byRecordLevel = new Map<string, HolyFireBinding & { points: { x: number; y: number }[] }>();
  for (const row of ir?.buildingHolyFirePoints ?? []) {
    const key = `${row.tribeId}|${row.typeId}|${row.editName}|${row.level}`;
    const binding = byRecordLevel.get(key);
    if (binding !== undefined) binding.points.push({ x: row.x, y: row.y });
    else {
      byRecordLevel.set(key, {
        name: HOLY_FIRE_EFFECT_NAME,
        points: [{ x: row.x, y: row.y }],
        perpetual: prayerSites.has(row.typeId),
      });
    }
  }
  const stages = sources.map((source) =>
    source?.stageLevels.map((level) =>
      byRecordLevel.get(`${source.record.tribeId}|${source.typeId}|${source.record.editName}|${level}`),
    ),
  );
  return (look, level) => {
    const source = sources[look];
    return source === undefined ? undefined : stages[look]?.[level - source.level];
  };
}
