import {
  type FootprintCell,
  footprintCellMaxAbsDx,
  fullStateBlockAreaCells,
  NEUTRAL_TINT,
} from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import {
  type AtlasFrame,
  type BodyLights,
  type BrightnessField,
  bodyLights,
  type DecorLook,
  type DecorRow,
  type ElevationField,
  halfCellToScreen,
  isDecorRow,
  type MapObjectSprite,
  type SpriteLayer,
} from '@open-northland/render';
import {
  drawsAsFlatDecor,
  drawsInGroundPass,
  landscapeRecordsByName,
  loopsFrames,
  playsOnceThenRests,
  servedAtlasStem,
  servedShadowStem,
} from '../ir/joins.js';
import { loadLayer, MissingAtlasError } from '../ir/load.js';
import type { ContentIr, LandscapeGfxRow } from '../ir/rows.js';
import { forEachPlacement } from '../map/placements.js';
import { nightLightLookup } from '../night-lights.js';
import { isGroundedWall } from './grounding.js';
import { seeThroughTypeIds } from './see-through.js';
import { footprintBrightness, unshadedLogicTypeIds } from './shading.js';
import { standingVegetationTypeIds, stillVegetationSway } from './sway.js';

/**
 * The map-object binding: each `objects` placement's `EditName` joins the `landscapeGfx` IR table for its
 * body atlas, frame list and animation flags. Both the join and the atlases live in the gitignored
 * `content/`, so a checkout without them renders no objects.
 */

/** The `objects` of a map's terrain (`TerrainObjects` in @open-northland/data). */
export interface MapObjectsData {
  readonly types: readonly string[];
  readonly placements: readonly number[];
  /** Per-placement 1-based level (`lmlv`), counting up from the lowest state ({@link stateIndexForLevel}). Absent → the full state. */
  readonly levels?: readonly number[] | undefined;
  /** Per-placement tint colour, `NEUTRAL_TINT` untinted. Absent → none is. */
  readonly tints?: readonly number[] | undefined;
}

/**
 * Which `GfxFrames` state list a placement's 1-based `lmlv` level picks. The level counts what remains or
 * has grown (level 1 the lowest state, level N the highest) while the record's lists are authored
 * highest-first, so the index is `N − level`. Pinned by calibration-by-observation on the bridge-map
 * corpus (source basis "Landscape-object layer"). Any out-of-range level, including the wall "intact"
 * sentinel `100`, falls back to the first (full) list.
 */
export function stateIndexForLevel(level: number, stateCount: number): number {
  return level >= 1 && level <= stateCount ? stateCount - level : 0;
}

/** One decoded atlas with its optional shadow twin; a 404 from a partial `content/` degrades to null. */
async function loadLayerOrNull(key: string, shadowStem?: string): Promise<SpriteLayer | null> {
  try {
    return await loadLayer(key, shadowStem);
  } catch (err) {
    if (err instanceof MissingAtlasError) return null;
    throw err;
  }
}

/** The resting `cadaver human bones` records of `ls_skeletons.bmd`, each a single still frame. */
const HUMAN_BONES_EDIT_NAMES = ['cadaver human bones01', 'cadaver human bones02', 'cadaver human bones03'];

/** The `debris wood` records of `ls_ground.bmd`, each a single still frame: the splinters a wrecked cart
 *  or catapult leaves on its ruin nodes. Approximation: the ruin landscape type the original scatters is
 *  not identified (docs/formats/VEHICLES.md), so these are picked by look. */
const WRECK_DEBRIS_EDIT_NAMES = ['debris wood 01', 'debris wood 02', 'debris wood 03', 'debris wood 04'];

/**
 * Resolve the decoded human bone-pile art for the combat-feedback layer. Returns `null` when the
 * `landscapeGfx` join or its atlas is absent, so the renderer falls back to its procedural pile.
 */
export function loadCombatBones(
  ir: ContentIr,
): Promise<{ source: SpriteLayer['source']; frames: AtlasFrame[] } | null> {
  return loadStillMarks(ir, HUMAN_BONES_EDIT_NAMES);
}

/** The wreck-debris twin of {@link loadCombatBones}; `null` falls back to the procedural planks. */
export function loadWreckDebris(
  ir: ContentIr,
): Promise<{ source: SpriteLayer['source']; frames: AtlasFrame[] } | null> {
  return loadStillMarks(ir, WRECK_DEBRIS_EDIT_NAMES);
}

/** The first frame of each named single-state record, all from the first record's atlas. */
async function loadStillMarks(
  ir: ContentIr,
  editNames: readonly string[],
): Promise<{ source: SpriteLayer['source']; frames: AtlasFrame[] } | null> {
  const rows = (ir.landscapeGfx ?? []).filter((r) => editNames.includes(r.editName ?? ''));
  const first = rows[0];
  if (first === undefined) return null;
  const key = servedAtlasStem(first);
  if (key === undefined) return null;
  const layer = await loadLayerOrNull(key);
  if (layer === null) return null;
  const frames = rows
    .map((r) => r.frames?.[0]?.bobIds[0])
    .filter((id): id is number => id !== undefined)
    .map((id) => layer.atlas.frames.get(id))
    .filter((f): f is AtlasFrame => f !== undefined);
  return frames.length > 0 ? { source: layer.source, frames } : null;
}

/** The palette the flame records draw with (`fire`, and variants like `fire_incense`): what marks an
 *  object as an open fire that lights the night. */
const FIRE_PALETTE = 'fire';

function drawsFlames(record: LandscapeGfxRow): boolean {
  const palette = record.paletteName?.toLowerCase();
  if (palette === undefined) return false;
  return palette === FIRE_PALETTE || palette.startsWith(`${FIRE_PALETTE}_`);
}

/** The tick a map's placed one-shot stages start their clips on: the map's first. A restored world past
 *  their end draws them resting from its first frame. */
const MAP_START_TICK = 0;

/**
 * The resolved sprites plus a placement-ordinal → sprite map (keyed by triplet index in
 * `objects.placements`), the join the `?map=` entry uses to hand a first-worked resource node's static
 * sprite over to the live sim pool.
 */
export interface LoadedMapObjects {
  readonly sprites: MapObjectSprite[];
  readonly byPlacement: ReadonlyMap<number, MapObjectSprite>;
}

/**
 * Body + shadow frames of one state's bob-id list, resolved in one pass so the pair stays index-aligned
 * across the 0×0-frame drops; a pose without a silhouette holds `undefined`. Null when no body frame
 * survives.
 */
export function pairedStateFrames(
  layer: Pick<SpriteLayer, 'atlas' | 'shadow'>,
  bobIds: readonly number[],
): { frames: AtlasFrame[]; shadowFrames: (AtlasFrame | undefined)[] } | null {
  const frames: AtlasFrame[] = [];
  const shadowFrames: (AtlasFrame | undefined)[] = [];
  for (const bobId of bobIds) {
    const f = layer.atlas.frames.get(bobId);
    if (f === undefined || f.width <= 0 || f.height <= 0) continue;
    frames.push(f);
    const s = layer.shadow?.atlas.frames.get(bobId);
    shadowFrames.push(s !== undefined && s.width > 0 && s.height > 0 ? s : undefined);
  }
  return frames.length === 0 ? null : { frames, shadowFrames };
}

/** One object type as a placement draws it, at one of its states. */
interface ResolvedType {
  readonly source: SpriteLayer['source'];
  readonly frames: MapObjectSprite['frames'];
  /** The cast-shadow twin frames, index-paired with {@link frames}; absent when no pose casts one. */
  readonly shadow: MapObjectSprite['shadow'];
  readonly decor: boolean;
  /** Flat vegetation the see-through view fades. */
  readonly seeThrough: boolean;
  readonly environmentSway: number | undefined;
  readonly groundPass: boolean;
  /** False for the tree logic types (the measured full-bright exemption). */
  readonly shaded: boolean;
  /** The ground cells the object's walk area covers, relative to its node: what
   *  {@link footprintBrightness} grades it against. */
  readonly walkFootprint: readonly FootprintCell[];
  /** A built wall whose foot sets into the ground ({@link isGroundedWall}). */
  readonly grounded: boolean;
  /** What it lights the night by: see {@link MapObjectSprite.light}. */
  readonly light: MapObjectSprite['light'];
  /** Whether it is a flame itself, which may burn in a torch another object draws. */
  readonly burns: boolean;
  /** What a decor row of the type draws; null for a type no row holds (tall, or a light). */
  readonly look: DecorLook | null;
}

/** An object type's states and the states it rests as once its clip has played, each indexed by state;
 *  a null entry resolved nothing and the placement falls back to state 0. */
interface ResolvedStates {
  readonly states: readonly (ResolvedType | null)[];
  readonly rests: readonly (ResolvedType | null)[];
  /** No record of the name, or an atlas that failed to load. */
  readonly missing: boolean;
  /** The atlases the type draws from. */
  readonly atlases: readonly string[];
}

/**
 * How far from its node, in half-cell nodes along either axis, the walk footprint of any landscape
 * record of `ir` reaches: the farthest ground an object's shade is graded by
 * ({@link footprintBrightness}).
 */
export function walkFootprintReach(ir: ContentIr): number {
  let reach = 0;
  for (const record of ir.landscapeGfx ?? []) {
    for (const cell of fullStateBlockAreaCells(record.walkBlockAreas)) {
      reach = Math.max(reach, footprintCellMaxAbsDx(cell), Math.abs(cell.dy));
    }
  }
  return reach;
}

/** The loader of one map's placement lists; see {@link mapObjectLoaders}. */
export type MapObjectLoader = (objects: MapObjectsData) => Promise<LoadedMapObjects>;

/** Each placement of a list drawn, by its ordinal: a decor row, a sprite, or undefined where its type
 *  draws nothing. */
export interface LoadedLandscape {
  readonly entries: readonly (MapObjectSprite | DecorRow | undefined)[];
}

/** A loader of placement lists into {@link LoadedLandscape}s. */
export type LandscapeLoader = (objects: MapObjectsData) => Promise<LoadedLandscape>;

/** The entries of a sprite loader's list of `count` placements. */
export function landscapeOf(loaded: LoadedMapObjects, count: number): LoadedLandscape {
  const entries: (MapObjectSprite | undefined)[] = new Array(count);
  for (const [placement, sprite] of loaded.byPlacement) entries[placement] = sprite;
  return { entries };
}

/**
 * Loaders of landscape object placement lists over one content set and one ground: `sprites` draws
 * each placement as a sprite, `landscape` the plain decor as rows the renderer keeps as numbers. They
 * resolve each object type once and keep it, so a type placed by a later list draws from the same
 * frames and shadow as before, which is what lets the renderer redraw an object in place when it is
 * placed again on moved ground. A list that first brings a cast shadow to an atlas loaded without one
 * resolves that atlas's types anew.
 */
export function mapObjectLoaders(
  ir: ContentIr,
  elevation?: ElevationField,
  brightness?: BrightnessField,
): { readonly sprites: MapObjectLoader; readonly landscape: LandscapeLoader } {
  const recordByName = landscapeRecordsByName(ir);
  const recordByIndex = new Map((ir.landscapeGfx ?? []).map((row) => [row.index, row]));
  const unshadedLogicTypes = unshadedLogicTypeIds(ir.landscape);
  const standingVegetation = standingVegetationTypeIds(ir.landscape);
  const seeThroughTypes = seeThroughTypeIds(ir.landscape);
  const lightsOf = nightLightLookup(ir, '');
  /** Each atlas asked for, with the shadow stem it was loaded with; null for one that failed to load. */
  const layers = new Map<string, { readonly layer: SpriteLayer | null; readonly shadowStem?: string }>();
  const resolved = new Map<string, ResolvedStates>();

  /** What a one-shot record rests as once its clip has played. */
  const restOf = (record: LandscapeGfxRow | undefined): LandscapeGfxRow | undefined =>
    record !== undefined && record.stageEndTarget !== undefined && playsOnceThenRests(record)
      ? recordByIndex.get(record.stageEndTarget)
      : undefined;

  // One ResolvedType per state list of a record. A record that `playsOnce` keeps every frame for its
  // one-shot clip.
  const resolveStates = (record: LandscapeGfxRow | undefined, playsOnce = false): (ResolvedType | null)[] => {
    if (record === undefined) return [];
    const key = servedAtlasStem(record);
    const layer = key !== undefined ? layers.get(key)?.layer : undefined;
    if (layer === undefined || layer === null) return [];
    // Per record: the full state's areas apply whatever state a list draws.
    const walkFootprint = fullStateBlockAreaCells(record.walkBlockAreas);
    const groundPass = drawsInGroundPass(record);
    return (record.frames ?? []).map((stateList) => {
      const paired = pairedStateFrames(layer, stateList.bobIds);
      if (paired === null) return null;
      const { frames, shadowFrames } = paired;
      const animated = loopsFrames(record) && frames.length > 1;
      const count = animated || playsOnce ? frames.length : 1;
      const shadowSource = layer.shadow?.source;
      const hasShadow =
        shadowSource !== undefined && shadowFrames.slice(0, count).some((s) => s !== undefined);
      const type: Omit<ResolvedType, 'look'> = {
        source: layer.source,
        frames: frames.slice(0, count),
        shadow: hasShadow ? { source: shadowSource, frames: shadowFrames.slice(0, count) } : undefined,
        decor: drawsAsFlatDecor(record),
        seeThrough: drawsAsFlatDecor(record) && seeThroughTypes.has(record.logicType),
        environmentSway: stillVegetationSway(record, animated || playsOnce, standingVegetation),
        groundPass,
        shaded: record.logicType === undefined || !unshadedLogicTypes.has(record.logicType),
        walkFootprint,
        grounded: isGroundedWall(record),
        // A flame marked in the night lights shines in the colour they give it.
        light: lightsOf(key, stateList.bobIds[0] ?? -1) ?? (drawsFlames(record) ? 'fire' : undefined),
        burns: drawsFlames(record),
      };
      return { ...type, look: type.decor && type.light === undefined ? lookOf(type) : null };
    });
  };

  /** Load the atlases the unresolved `types` draw from, then resolve them. */
  const resolve = async (types: readonly string[]): Promise<void> => {
    const fresh = [...new Set(types)].filter((type) => !resolved.has(type));
    // The types' own records first, then the records they rest as: the order a shadow stem is picked in.
    const own = fresh.map((type) => recordByName.get(type));
    const records = [...own, ...own.map(restOf)];
    const wanted = new Map<string, string | undefined>();
    for (const record of records) {
      const key = record !== undefined ? servedAtlasStem(record) : undefined;
      if (key === undefined) continue;
      const shadowStem = servedShadowStem(record?.shadowBmd);
      // The first defined shadow stem wins: records sharing one atlas may differ in `shadowBmd`, and a
      // plain first-wins would let a shadow-less record block the twin for every type on that atlas.
      if (!wanted.has(key) || (wanted.get(key) === undefined && shadowStem !== undefined)) {
        wanted.set(key, shadowStem);
      }
    }
    await Promise.all(
      [...wanted].map(async ([key, shadowStem]) => {
        const held = layers.get(key);
        if (held !== undefined && (held.shadowStem !== undefined || shadowStem === undefined)) return;
        const layer = await loadLayerOrNull(key, shadowStem);
        layers.set(key, { layer, ...(shadowStem !== undefined ? { shadowStem } : {}) });
        // The types drawn from the atlas as it was held take its shadows too.
        if (held === undefined) return;
        for (const [type, states] of resolved) if (states.atlases.includes(key)) resolved.delete(type);
      }),
    );
    for (const type of new Set(types)) {
      if (resolved.has(type)) continue;
      const record = recordByName.get(type);
      const rest = restOf(record);
      // A one-shot type whose resting record drew nothing keeps to its first frame, as one that has no
      // clip.
      const rests = resolveStates(rest);
      const atlases = [record, rest].flatMap((row) => {
        const key = row !== undefined ? servedAtlasStem(row) : undefined;
        return key === undefined ? [] : [key];
      });
      // Only an unknown name or an atlas that failed to load is missing graphics. A record drawn by
      // another pass (a ground-lift wave) or whose own frame lists name no drawable bob (the invisible
      // `block`s and walls, a test object) draws nothing by its data.
      const ownKey =
        record === undefined || record.userFxMatrix === true ? undefined : servedAtlasStem(record);
      resolved.set(type, {
        states: resolveStates(
          record,
          rests.some((state) => state !== null),
        ),
        rests,
        missing: record === undefined || (ownKey !== undefined && layers.get(ownKey)?.layer == null),
        atlases,
      });
    }
  };

  /** The lift of an object on node `(hx, hy)`: a draw offset only, as `y` (the feet anchor and depth
   *  key) stays pre-lift so objects occlude by map row. */
  const liftAt = (hx: number, hy: number): number => elevation?.liftAtNode(hx, hy) ?? 0;

  /** The baked `embr` multiplier over the ground an object of `type` on node `(hx, hy)` covers;
   *  undefined for the types `unshadedLogicTypeIds` exempts. Named approximation: the engine's alpha blit
   *  folds the shade into each Double8Bit bob's baked per-pixel alpha (a = alphaByte·(256−shade)/256),
   *  while shading here is a colour multiplier over unchanged alpha. Identical at neutral shade,
   *  divergent on embr-shaded cells. */
  const shadeAt = (type: ResolvedType, hx: number, hy: number): number | undefined =>
    brightness?.shaded && type.shaded
      ? footprintBrightness(brightness, hx, hy, type.walkFootprint)
      : undefined;

  /** The sprite of `type` placed at node `(hx, hy)`, tinted `tint` (`0xRRGGBB`, absent for none).
   *  Its optional fields are assigned, not spread: a large map's load builds hundreds of thousands. */
  const placeAt = (type: ResolvedType, hx: number, hy: number, tint: number | undefined): MapObjectSprite => {
    const screen = halfCellToScreen(hx, hy);
    const lift = liftAt(hx, hy);
    const shade = shadeAt(type, hx, hy);
    const sprite: { -readonly [K in keyof MapObjectSprite]: MapObjectSprite[K] } = {
      x: screen.x,
      y: screen.y,
      source: type.source,
      frames: type.frames,
      scale: 1,
      decor: type.decor,
      // The map stores no per-object phase, so this gradient is invented here: neighbouring half-cells
      // stay within one frame of each other while the surface avoids pulsing as one stamp.
      phase: hx + hy,
    };
    if (type.shadow !== undefined) sprite.shadow = type.shadow;
    if (type.environmentSway !== undefined) sprite.environmentSway = type.environmentSway;
    if (type.seeThrough) sprite.seeThrough = true;
    if (type.groundPass) sprite.groundPass = true;
    if (type.grounded) sprite.grounded = true;
    if (type.light !== undefined) sprite.light = type.light;
    if (lift !== 0) sprite.lift = lift;
    if (shade !== undefined) sprite.brightness = shade;
    if (tint !== undefined) sprite.tint = tint;
    return sprite;
  };

  /** The decor row of `type`, which a row holds ({@link ResolvedType.look}), at node `(hx, hy)`: the
   *  numbers of the sprite {@link placeAt} makes of it, in one shape for every row. */
  const rowAt = (
    look: DecorLook,
    type: ResolvedType,
    hx: number,
    hy: number,
    tint: number | undefined,
  ): DecorRow => ({
    look,
    hx,
    hy,
    phase: hx + hy,
    lift: liftAt(hx, hy),
    brightness: shadeAt(type, hx, hy),
    tint,
  });

  /** The colour of a placement's tint, undefined where it has none. */
  const tintOf = (objects: MapObjectsData, placement: number): number | undefined => {
    const colour = objects.tints?.[placement] ?? NEUTRAL_TINT;
    return colour === NEUTRAL_TINT ? undefined : colour;
  };

  /** Each placement of `objects` drawn: a row where `rows` asks for one and the type has a look, else
   *  a sprite; undefined where its type draws nothing. */
  const place = async (
    objects: MapObjectsData,
    rows: boolean,
  ): Promise<(MapObjectSprite | DecorRow | undefined)[]> => {
    await resolve(objects.types);
    const types = objects.types.map((type) => resolved.get(type));
    const entries: (MapObjectSprite | DecorRow | undefined)[] = new Array(objects.placements.length / 3);
    let skipped = 0;
    const fires: PlacedPoint[] = [];
    const torches: { readonly placement: number; readonly light: BodyLights }[] = [];
    forEachPlacement(objects.placements, (hx, hy, typeIndex, placement) => {
      const resolvedType = types[typeIndex];
      const states = resolvedType?.states ?? [];
      const level = objects.levels?.[placement];
      const type = states[stateIndexForLevel(level ?? states.length, states.length)] ?? states[0];
      if (type === null || type === undefined) {
        if (resolvedType?.missing === true) skipped++;
        return;
      }
      // Approximation: the stage it rests as keeps the placement's level, as a falling tree and its
      // trunk both count the tree's wood (`LogicMaximumValency` 5 on each).
      const rests = resolvedType?.rests ?? [];
      const rest = rests[stateIndexForLevel(level ?? rests.length, rests.length)] ?? rests[0];
      const tint = tintOf(objects, placement);
      const still = rest === null || rest === undefined;
      if (rows && still && type.look !== null) {
        entries[placement] = rowAt(type.look, type, hx, hy, tint);
        return;
      }
      const placed = placeAt(type, hx, hy, tint);
      if (type.burns) fires.push({ x: placed.x, y: placed.y - (placed.lift ?? 0) });
      else if (type.light !== undefined && type.light !== 'fire')
        torches.push({ placement, light: type.light });
      entries[placement] = still
        ? placed
        : { ...placed, once: { from: MAP_START_TICK, rest: placeAt(rest, hx, hy, tint) } };
    });
    for (const { placement, light } of torches) {
      const torch = entries[placement];
      if (torch === undefined || isDecorRow(torch)) continue;
      const own = withoutBurning(light, torch, fires);
      if (own === light) continue;
      const { light: _, ...unlit } = torch;
      entries[placement] = own === undefined ? unlit : { ...unlit, light: own };
    }
    if (skipped > 0) {
      diag.warn(
        'content',
        `loadMapObjects: ${skipped} of ${objects.placements.length / 3} placements name no record or an atlas that failed to load`,
      );
    }
    return entries;
  };

  return {
    sprites: async (objects) => {
      const entries = await place(objects, false);
      const out: MapObjectSprite[] = [];
      const byPlacement = new Map<number, MapObjectSprite>();
      entries.forEach((entry, placement) => {
        if (entry === undefined || isDecorRow(entry)) return;
        out.push(entry);
        byPlacement.set(placement, entry);
      });
      return { sprites: out, byPlacement };
    },
    landscape: async (objects) => ({ entries: await place(objects, true) }),
  };
}

/** A point the map drew something at, lifted by its ground, world px. */
interface PlacedPoint {
  readonly x: number;
  readonly y: number;
}

/** Where a map's author stood the fire that burns in a torch, from the middle of the torch's drawn flame:
 *  this far to a side, above it and below it at most, world px. */
const FIRE_ASIDE_PX = 24;
const FIRE_ABOVE_PX = 60;
const FIRE_BELOW_PX = 40;

/** `light` without the flames one of `fires` already burns in: `light` itself when none does, undefined
 *  when nothing is left. */
function withoutBurning(
  light: BodyLights,
  { x, y, lift = 0, scale }: MapObjectSprite,
  fires: readonly PlacedPoint[],
): BodyLights | undefined {
  if (fires.length === 0) return light;
  const own = light.openings.filter(({ kind, bounds }) => {
    if (kind !== 'fire') return true;
    const flameX = x + (bounds.left + bounds.width / 2) * scale;
    const flameY = y - lift + (bounds.top + bounds.height / 2) * scale;
    return !fires.some((fire) => {
      const down = fire.y - flameY;
      return Math.abs(fire.x - flameX) <= FIRE_ASIDE_PX && down >= -FIRE_ABOVE_PX && down <= FIRE_BELOW_PX;
    });
  });
  if (own.length === light.openings.length) return light;
  return own.length === 0 ? undefined : bodyLights(own);
}

/** What a decor row of `type` draws: the fields of its sprite every row of it shares. */
function lookOf(type: Omit<ResolvedType, 'look'>): DecorLook {
  return {
    source: type.source,
    frames: type.frames,
    ...(type.shadow === undefined ? {} : { shadow: type.shadow }),
    ...(type.environmentSway === undefined ? {} : { environmentSway: type.environmentSway }),
    ...(type.seeThrough ? { seeThrough: true } : {}),
    ...(type.groundPass ? { groundPass: true } : {}),
    ...(type.grounded ? { grounded: true } : {}),
  };
}

/** The sprites of one map's placement lists: {@link mapObjectLoaders}' sprite loader. */
export function mapObjectLoader(
  ir: ContentIr,
  elevation?: ElevationField,
  brightness?: BrightnessField,
): MapObjectLoader {
  return mapObjectLoaders(ir, elevation, brightness).sprites;
}

/** The sprites of one placement list, its types resolved for this list alone. */
export function loadMapObjects(
  objects: MapObjectsData,
  ir: ContentIr,
  elevation?: ElevationField,
  brightness?: BrightnessField,
): Promise<LoadedMapObjects> {
  return mapObjectLoader(ir, elevation, brightness)(objects);
}
