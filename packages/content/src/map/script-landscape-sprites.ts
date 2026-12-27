import {
  type BrightnessField,
  type ElevationField,
  type FlamePoint,
  flamePoint,
  type MapObjectSprite,
} from '@open-northland/render';
import type { MissionScript, ScriptLandscapePlacement } from '@open-northland/sim';
import type { ContentIr } from '../ir/rows.js';
import { loadMapObjects } from '../object-gfx/objects.js';

export interface ScriptLandscapeSprites {
  readonly spriteFor: (placement: ScriptLandscapePlacement) => MapObjectSprite | undefined;
  /** Where the script may stand a flame, lifted by its ground, world px. */
  readonly flames: readonly FlamePoint[];
}

function spriteKey(typeId: number, hx: number, hy: number, level: number): string {
  return `${typeId},${hx},${hy},${level}`;
}

/** Script coordinates are immutable, so their atlas and placement joins can finish before the first tick. */
export async function loadScriptLandscapeSprites(
  script: MissionScript,
  ir: ContentIr,
  elevation: ElevationField,
  brightness: BrightnessField,
  loadObjects: typeof loadMapObjects = loadMapObjects,
): Promise<ScriptLandscapeSprites> {
  const records = new Map((ir.landscapeGfx ?? []).map((row) => [row.index, row]));
  const keys: string[] = [];
  const unique = new Set<string>();
  const types: string[] = [];
  const placements: number[] = [];
  const levels: number[] = [];
  for (const mission of script.missions) {
    for (const op of mission.results) {
      if (op.opcode !== 'SetLandscape') continue;
      const record = records.get(op.landscape);
      if (record?.editName === undefined || (record.frames?.length ?? 0) === 0) continue;
      const key = spriteKey(op.landscape, op.point.hx, op.point.hy, op.level);
      if (unique.has(key)) continue;
      unique.add(key);
      placements.push(op.point.hx, op.point.hy, types.length);
      types.push(record.editName);
      levels.push(op.level);
      keys.push(key);
    }
  }
  const loaded = await loadObjects({ types, placements, levels }, ir, elevation, brightness);
  const templates = new Map<string, MapObjectSprite>();
  const flames: FlamePoint[] = [];
  for (const [index, sprite] of loaded.byPlacement) {
    const key = keys[index];
    if (key !== undefined) templates.set(key, sprite);
    // A line of level 0 only clears its point.
    if (sprite.burns === true && (levels[index] ?? 0) > 0) flames.push(flamePoint(sprite));
  }
  // Approximation: a one-shot stage the script places starts its clip on the map's first tick, as the
  // map's own do, so one placed later rests from the start.
  const spriteFor: ScriptLandscapeSprites['spriteFor'] = (placement) => {
    const template = templates.get(spriteKey(placement.typeId, placement.hx, placement.hy, placement.level));
    if (template === undefined) return undefined;
    const { once } = template;
    // The layer keys a sprite by identity, so each copy rests as a still of its own.
    return once === undefined || once.rest === null
      ? { ...template }
      : { ...template, once: { ...once, rest: { ...once.rest } } };
  };
  return { spriteFor, flames };
}
