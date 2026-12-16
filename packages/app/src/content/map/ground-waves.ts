import { diag } from '@open-northland/platform/log';
import type {
  AtlasFrame,
  ElevationField,
  GroundWave,
  GroundWaveLook,
  GroundWaveRows,
  SpriteLayer,
} from '@open-northland/render';
import { halfCellToScreen, halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { landscapeRecordsByName } from '../ir/joins.js';
import { loadDisplacementLayer, MissingAtlasError } from '../ir/load.js';
import type { ContentIr, LandscapeGfxRow } from '../ir/rows.js';
import { type MapObjectsData, stateIndexForLevel } from '../object-gfx/objects.js';
import { forEachPlacement } from './placements.js';

/** The served displacement atlas of a record's bob set, where the pipeline keeps raw values. */
function effectAtlasStem(record: Pick<LandscapeGfxRow, 'bmd'>): string | undefined {
  const bmd = record.bmd;
  if (bmd === undefined || bmd.trim() === '') return undefined;
  return `${bmd.slice(bmd.lastIndexOf('/') + 1).replace(/\.bmd$/i, '')}.indexed`;
}

/** The waves plus a placement-ordinal map, the key a script's landscape removal names them by. */
export interface LoadedGroundWaves {
  readonly waves: readonly GroundWave[];
  readonly byPlacement: ReadonlyMap<number, GroundWave>;
}

/**
 * The map's `GfxUserFXMatrix` placements (the shore waves) as ground-lift effects. Their frames loop one
 * per sim tick from the original's per-node phase `x + 2y`; which lattice the original's node
 * coordinates count in is unconfirmed, so the half-cell is used.
 */
export function loadGroundWaves(
  objects: MapObjectsData,
  ir: ContentIr,
  elevation?: ElevationField,
): Promise<LoadedGroundWaves> {
  return loadWaves(objects, landscapeRecordsByName(ir), elevation);
}

/** {@link loadGroundWaves} for many lists of one map, its content's records read once, the waves as rows,
 *  which an editor holds without an object a wave. `keep` is asked of each wave's placement once its art
 *  loaded: a wave it refuses is left out. */
export function groundWaveRowLoader(
  ir: ContentIr,
  elevation: Pick<ElevationField, 'liftAtNode'>,
): (objects: MapObjectsData, keep?: (placement: number) => boolean) => Promise<GroundWaveRows> {
  const recordByName = landscapeRecordsByName(ir);
  return async (objects, keep) => {
    const types = await waveTypesOf(objects, recordByName);
    const looks: GroundWaveLook[] = [];
    const lookIds = new Map<readonly AtlasFrame[], number>();
    const x: number[] = [];
    const y: number[] = [];
    const lift: number[] = [];
    const phase: number[] = [];
    const look: number[] = [];
    forEachPlacement(objects.placements, (hx, hy, typeIndex, placement) => {
      const frames = waveFramesOf(types[typeIndex], objects, placement);
      const source = types[typeIndex]?.source;
      if (frames === undefined || source === undefined || keep?.(placement) === false) return;
      let id = lookIds.get(frames);
      if (id === undefined) {
        id = looks.push({ source, frames }) - 1;
        lookIds.set(frames, id);
      }
      x.push(halfCellToScreenX(hx, hy));
      y.push(halfCellToScreenY(hy));
      lift.push(elevation.liftAtNode(hx, hy));
      phase.push(wavePhase(hx, hy));
      look.push(id);
    });
    return { count: x.length, x, y, lift, phase, look, looks };
  };
}

/** A wave's start offset into its loop, from its node. */
const wavePhase = (hx: number, hy: number): number => hx + 2 * hy;

/** A wave type's art: its page and, per state, the non-empty frames. */
interface WaveType {
  readonly source: SpriteLayer['source'];
  readonly states: readonly (readonly AtlasFrame[])[];
}

/** The art of each of `objects`' types; undefined for a type that is no wave or whose atlas is
 *  missing. */
async function waveTypesOf(
  objects: MapObjectsData,
  recordByName: ReadonlyMap<string, LandscapeGfxRow>,
): Promise<(WaveType | undefined)[]> {
  const effectTypes = objects.types.map((type) => {
    const record = recordByName.get(type);
    return record?.userFxMatrix === true ? record : undefined;
  });
  const stems = new Set(effectTypes.flatMap((r) => (r === undefined ? [] : [effectAtlasStem(r)])));
  const layers = new Map<string, SpriteLayer>();
  await Promise.all(
    [...stems].map(async (stem) => {
      if (stem === undefined) return;
      try {
        layers.set(stem, await loadDisplacementLayer(stem));
      } catch (err) {
        if (!(err instanceof MissingAtlasError)) throw err;
        diag.warn('content', `ground waves: effect atlas ${stem} missing`);
      }
    }),
  );
  // Per type, per state list: the non-empty frames of that list.
  return effectTypes.map((record) => {
    const stem = record === undefined ? undefined : effectAtlasStem(record);
    const layer = stem === undefined ? undefined : layers.get(stem);
    if (record === undefined || layer === undefined) return undefined;
    return {
      source: layer.source,
      states: (record.frames ?? []).map((list) =>
        list.bobIds
          .map((id) => layer.atlas.frames.get(id))
          .filter((f): f is AtlasFrame => f !== undefined && f.width > 0 && f.height > 0),
      ),
    };
  });
}

/** The frames placement `placement` of `type` loops, by its level; undefined for none. */
function waveFramesOf(
  type: WaveType | undefined,
  objects: MapObjectsData,
  placement: number,
): readonly AtlasFrame[] | undefined {
  if (type === undefined) return undefined;
  const level = objects.levels?.[placement] ?? type.states.length;
  const frames = type.states[stateIndexForLevel(level, type.states.length)] ?? type.states[0];
  return frames === undefined || frames.length === 0 ? undefined : frames;
}

async function loadWaves(
  objects: MapObjectsData,
  recordByName: ReadonlyMap<string, LandscapeGfxRow>,
  elevation: ElevationField | undefined,
): Promise<LoadedGroundWaves> {
  const types = await waveTypesOf(objects, recordByName);
  const waves: GroundWave[] = [];
  const byPlacement = new Map<number, GroundWave>();
  forEachPlacement(objects.placements, (hx, hy, typeIndex, placement) => {
    const type = types[typeIndex];
    const frames = waveFramesOf(type, objects, placement);
    if (type === undefined || frames === undefined) return;
    const screen = halfCellToScreen(hx, hy);
    const lift = elevation?.liftAtNode(hx, hy) ?? 0;
    const wave: GroundWave = {
      x: screen.x,
      y: screen.y,
      source: type.source,
      frames,
      phase: wavePhase(hx, hy),
      ...(lift !== 0 ? { lift } : {}),
    };
    waves.push(wave);
    byPlacement.set(placement, wave);
  });
  return { waves, byPlacement };
}
