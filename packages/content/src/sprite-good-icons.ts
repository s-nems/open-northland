import type { ContentSet, VehicleGraphics } from '@open-northland/data';
import { type AtlasManifest, DEFAULT_FACING, frameOf, type SpriteFrameRef } from '@open-northland/render';
import { systems } from '@open-northland/sim';
import { animalBinding } from './animal-gfx/bindings.js';
import { loadAtlasManifest } from './bob-atlases.js';
import { ANIMAL_BODY_IMAGELIB, ANIMAL_PALETTE_BY_TRIBE, animalBodyStem } from './catalog/animal-roster.js';
import { ANIMAL_TRIBE_HARES } from './catalog/animal-tribes.js';
import { FISH_ATLAS } from './fish-gfx.js';
import { sequencesFor } from './ir/joins.js';
import { loadIr } from './ir/load.js';
import type { ContentIr } from './ir/rows.js';
import { vehicleAtlasStem, vehicleGraphicsRows, vehicleLook } from './vehicle-gfx/bindings.js';

/**
 * The picture of a good without an `ls_goods` pile of its own: a vehicle good draws the vehicle standing, a
 * species good the animal standing, the fish a swarm fish, each one frame of the served atlas the map
 * draws it from. A vehicle cuts from its baked body, never the indexed one, whose pixels are palette
 * indices.
 *
 * Approximation: the original draws nothing for vehicle and species goods. A species good sits on the
 * void landscape type with no `ls_goods` record, and a vehicle good is built on a yard, never shelved.
 */

/** A served atlas manifest's fields an icon reads. */
export interface ServedAtlas {
  readonly width: number;
  readonly height: number;
  readonly image: string;
  readonly palette?: string;
  readonly frames: readonly {
    readonly bobId: number;
    readonly rect: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };
  }[];
}

const atlasByStem = new Map<string, Promise<AtlasManifest | null>>();

/** A stem's manifest, decoded once per page; null when not served. */
export function servedAtlas(stem: string): Promise<AtlasManifest | null> {
  let pending = atlasByStem.get(stem);
  if (pending === undefined) {
    pending = loadAtlasManifest(stem);
    atlasByStem.set(stem, pending);
  }
  return pending;
}

/** One frame of a served sheet. */
export interface SpriteIconFrame {
  readonly stem: string;
  readonly atlas: ServedAtlas;
  readonly bobId: number;
}

/** The facing an animal is cut at: `0` is SW in the body strip's block order, the near-side view whose
 *  silhouette still reads as the animal once it is shrunk into an icon. */
const ANIMAL_ICON_FACING = 0;
/** The walk strip's block with the whole body turned sideways. */
const ANIMAL_SIDE_FACING = 1;

/** A `vehicletype` row's fields the picture join reads. */
interface VehicleTypeRow {
  readonly typeId?: number;
  readonly transformVehicleType?: number | undefined;
}

/** A cart that recruits a draught animal is drawn as the harnessed type it becomes: the ox cart's yard
 *  spawns the ox-less cart, and the player ordered the ox cart. */
function finalVehicleType(vehicles: readonly VehicleTypeRow[], vehicleType: number): number {
  const seen = new Set<number>();
  let current = vehicleType;
  while (!seen.has(current)) {
    seen.add(current);
    const next = vehicles.find((v) => v.typeId === current)?.transformVehicleType;
    if (next === undefined) return current;
    current = next;
  }
  return vehicleType;
}

/**
 * The graphics rows a picture of the vehicle `spawned` tries in order: `tribe`'s own row first, then
 * every other tribe's from the lowest, so a tribe with no row (or an unserved one) borrows a look. The
 * tribes do not share every body: the viking trade ship has a hull of its own.
 */
export function vehiclePictureRows(
  ir: ContentIr,
  vehicles: readonly VehicleTypeRow[],
  spawned: number,
  tribe?: number,
): readonly VehicleGraphics[] {
  const vehicleType = finalVehicleType(vehicles, spawned);
  return vehicleGraphicsRows(ir)
    .filter((row) => row.vehicleType === vehicleType)
    .sort((a, b) => Number(b.tribe === tribe) - Number(a.tribe === tribe) || a.tribe - b.tribe);
}

/** The standing frame of the first of `rows` whose baked body is served and binds a wait. */
export async function standingVehicleFrame(
  rows: readonly VehicleGraphics[],
): Promise<SpriteIconFrame | null> {
  for (const row of rows) {
    const stem = vehicleAtlasStem(row);
    const atlas = await servedAtlas(stem);
    if (atlas === null) continue;
    const drawable = new Set(
      atlas.frames.filter((f) => f.rect.width > 0 && f.rect.height > 0).map((f) => f.bobId),
    );
    const look = vehicleLook(row, new Set([stem]), new Map([[stem, drawable]]));
    if (look !== undefined) return { stem, atlas, bobId: frameOf(look.idle, DEFAULT_FACING, 0) };
  }
  return null;
}

function vehicleIcon(ir: ContentIr, content: ContentSet, vehicleHouse: number) {
  const spawned = content.buildings.find((b) => b.typeId === vehicleHouse)?.vehicleType;
  if (spawned === undefined) return null;
  return standingVehicleFrame(vehiclePictureRows(ir, content.vehicles, spawned));
}

/** The stem and bob an animal tribe stands in; null for a tribe with no bound body. */
export function animalIconBob(
  ir: ContentIr,
  tribe: number,
): { readonly stem: string; readonly bobId: number } | null {
  const palette = ANIMAL_PALETTE_BY_TRIBE.get(tribe);
  const binding = animalBinding(ir, tribe, sequencesFor(ir, ANIMAL_BODY_IMAGELIB));
  if (palette === undefined || binding === null) return null;
  const idle: SpriteFrameRef = binding.idle;
  return { stem: animalBodyStem(palette), bobId: frameOf(idle, ANIMAL_ICON_FACING, 0) };
}

/** The stem and bob of a species in side view, walking: a resting pose can face the reader and shrink
 *  to a blob (the dog sits head on, the duck floats end on). Null for a tribe with no bound body. */
export function animalPictureBob(
  ir: ContentIr,
  tribe: number,
): { readonly stem: string; readonly bobId: number } | null {
  const palette = ANIMAL_PALETTE_BY_TRIBE.get(tribe);
  const binding = animalBinding(ir, tribe, sequencesFor(ir, ANIMAL_BODY_IMAGELIB));
  if (palette === undefined || binding === null) return null;
  return {
    stem: animalBodyStem(palette),
    bobId: frameOf(binding.moving ?? binding.idle, ANIMAL_SIDE_FACING, 0),
  };
}

async function animalIcon(ir: ContentIr, tribe: number) {
  const bob = animalIconBob(ir, tribe);
  if (bob === null) return null;
  const atlas = await servedAtlas(bob.stem);
  return atlas === null ? null : { ...bob, atlas };
}

/** The swarm fish seen side on, head to the right. */
const FISH_ICON_BOB = 4;

/**
 * The swarm fish for the good the swarm yields, the fish the map draws in the water, since the fish has no
 * pile of its own; null for any other good, or when the atlas is not served.
 */
export async function swarmFishIcon(content: ContentSet, goodId: string): Promise<SpriteIconFrame | null> {
  const good = content.goods.find((g) => g.id === goodId);
  if (good === undefined || good.typeId !== systems.fishGoodOf(content)) return null;
  const atlas = await servedAtlas(FISH_ATLAS);
  return atlas === null ? null : { stem: FISH_ATLAS, atlas, bobId: FISH_ICON_BOB };
}

/** Goods that name no species of their own, by the animal drawn for them: the hunter's prey is a token. */
const STAND_IN_SPECIES_BY_GOOD: Readonly<Record<string, number | undefined>> = {
  prey: ANIMAL_TRIBE_HARES,
};

/** The sprite frame a vehicle or species good draws as its icon; null for any other good, or when the
 *  IR or the atlas is not served. */
export async function spriteGoodIcon(content: ContentSet, goodId: string): Promise<SpriteIconFrame | null> {
  const found = content.goods.find((g) => g.id === goodId);
  if (found === undefined) return null;
  const good =
    found.artBase === undefined ? found : (content.goods.find((g) => g.id === found.artBase) ?? found);
  const { vehicleHouse } = good;
  const tribe =
    systems.livestockTribeOfGood(content, good.typeId) ?? STAND_IN_SPECIES_BY_GOOD[good.id] ?? null;
  if (vehicleHouse === undefined && tribe === null) return null;
  const ir = await loadIr();
  if (ir === null) return null;
  if (vehicleHouse !== undefined) return vehicleIcon(ir, content, vehicleHouse);
  return tribe === null ? null : animalIcon(ir, tribe);
}
