import { BUILDING_KIND, type BuildingType } from '@open-northland/data';
import { Building, type GoodsLine, mapBriefOf, playerPlacementTribes } from '../../../components/index.js';
import type { PlayerCommand } from '../../../core/commands/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { HalfCellNode } from '../../../nav/halfcell.js';
import { NO_COMPONENT, type TerrainGraph } from '../../../nav/terrain/index.js';
import { buildingTypeByContentId } from '../../ai-shared/content-lookup.js';
import { homeSettlers } from '../../ai-shared/home-roster.js';
import { anchorCentroid, anchorNodeOf } from '../../ai-shared/node-geometry.js';
import { isAllocatableMan } from '../../ai-shared/workforce/pool.js';
import type { SystemContext } from '../../context.js';
import { typeAllowed } from '../../progression/availability.js';
import { buildingEnabled, goodEnabled } from '../../progression/index.js';
import { HEADQUARTERS_BUILDING_ID } from '../../readviews/index.js';
import { billTablesOf } from '../../stores/index.js';
import { homeStockOf } from '../home-stock.js';
import { type PlaceCommand, placementSpot, siteCommand } from './ground/placement.js';
import { type BuildOrder, type BuildOrderEntry, linesByPriority } from './order/entries.js';
import { BASE_REPLACEMENT_ENTRY, BASE_REPLACEMENT_IDS, BASELESS_CONSTRUCTION_SITES } from './order/limits.js';
import { namedPapers } from './steps/papers.js';
import { billSourced, goodsMadeBy } from './supply/bill-sources.js';
import { seatSiege } from './towers/siege.js';

/** The first of {@link BASE_REPLACEMENT_IDS} the seat may raise and has a source for every good of its
 *  bill ({@link billSourced}), else the lowest tier the content has. */
function baseReplacementType(
  world: World,
  ctx: SystemContext,
  player: number,
  tribe: number,
  madeGoods: () => ReadonlySet<number>,
): BuildingType | undefined {
  let lowest: BuildingType | undefined;
  for (const id of BASE_REPLACEMENT_IDS) {
    const type = buildingTypeByContentId(ctx.content, id);
    if (type === undefined) continue;
    lowest = type;
    const entry = { ...BASE_REPLACEMENT_ENTRY, building: id };
    if (
      buildingEnabled(world, ctx, player, tribe, type.typeId) &&
      billSourced(world, ctx, player, entry, madeGoods)
    )
      return type;
  }
  return lowest;
}

/** Where the seat's start headquarters stood, as the map brief recorded it, or null. */
function startHeadquartersNode(world: World, ctx: SystemContext, player: number): HalfCellNode | null {
  const hq = buildingTypeByContentId(ctx.content, HEADQUARTERS_BUILDING_ID);
  if (hq === undefined) return null;
  const start = mapBriefOf(world)?.seats.find((seat) => seat.player === player);
  const record = start?.buildings.find((b) => b.buildingType === hq.typeId);
  return record === undefined ? null : { hx: record.hx, hy: record.hy };
}

/** The land most of the seat's working men stand on, the lowest-id man's on a tie, and where they settle on it
 *  (authored): their centroid, or that land's first man where it falls off the land. Null for a seat with no
 *  man who could raise anything, as a lone hero or a band of soldiers. */
function settledGround(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
): { readonly land: number; readonly centre: HalfCellNode } | null {
  const byLand = new Map<number, { readonly men: Entity[]; readonly first: HalfCellNode }>();
  for (const e of homeSettlers(world, ctx, player)) {
    const node = isAllocatableMan(world, ctx, e) ? anchorNodeOf(world, e) : null;
    if (node === null) continue;
    const land = terrain.componentOf(terrain.nodeAtClamped(node.hx, node.hy));
    if (land === NO_COMPONENT) continue;
    const group = byLand.get(land);
    if (group === undefined) byLand.set(land, { men: [e], first: node });
    else group.men.push(e);
  }
  let settled: { readonly land: number; readonly men: Entity[]; readonly first: HalfCellNode } | null = null;
  for (const [land, group] of byLand)
    if (settled === null || group.men.length > settled.men.length) settled = { land, ...group };
  if (settled === null) return null;
  const centre = anchorCentroid(world, settled.men);
  const onLand = centre !== null && liesOn(terrain, centre, settled.land);
  return { land: settled.land, centre: onLand ? centre : settled.first };
}

function liesOn(terrain: TerrainGraph, node: HalfCellNode, land: number): boolean {
  return terrain.componentOf(terrain.nodeAtClamped(node.hx, node.hy)) === land;
}

/** Where a seat with no base puts one up: where its start headquarters stood, else at the centroid of what
 *  stands, else among its men ({@link settledGround}), who also decide when that spot is off their land. */
export function baselessCentre(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  owned: readonly Entity[],
): HalfCellNode | null {
  const ground = settledGround(world, ctx, terrain, player);
  const former = startHeadquartersNode(world, ctx, player) ?? anchorCentroid(world, owned);
  if (former === null || ground === null) return former ?? ground?.centre ?? null;
  return liesOn(terrain, former, ground.land) ? former : ground.centre;
}

/**
 * The undiscovered goods of the lowest warehouse's bill while the seat may raise no warehouse yet, else none.
 * A living worker of a good's trade discovers it and the house opens with its bill's goods, so a seat that
 * starts with people alone puts them to these first. A warehouse the map bans never opens, so it is skipped.
 */
export function lockedBaseGoods(world: World, ctx: SystemContext, player: number): readonly number[] {
  const tribe = playerPlacementTribes(world, player)?.[0];
  if (tribe === undefined) return [];
  let lowest: BuildingType | undefined;
  for (const id of BASE_REPLACEMENT_IDS) {
    const type = buildingTypeByContentId(ctx.content, id);
    if (type === undefined || !typeAllowed(world, ctx, player, tribe, 'house', type.typeId)) continue;
    if (buildingEnabled(world, ctx, player, tribe, type.typeId)) return [];
    lowest = type;
  }
  if (lowest === undefined) return [];
  return baseBill(world, ctx, lowest)
    .map((line) => line.goodType)
    .filter((good) => !goodEnabled(world, ctx, player, tribe, good));
}

function baseBill(world: World, ctx: SystemContext, base: BuildingType): readonly GoodsLine[] {
  return billTablesOf(world, ctx.content).constructionBillByBuilding.get(base.typeId) ?? [];
}

/** The step of `order` raising the farm of a crop `base`'s bill takes while the seat neither grows nor
 *  stores it, or null: a crop has a harvest atomic like a deposit, but grows only once a farm sows it. */
function missingCropStep(
  world: World,
  ctx: SystemContext,
  player: number,
  order: BuildOrder,
  base: BuildingType,
  tribe: number,
  madeGoods: () => ReadonlySet<number>,
): { readonly type: BuildingType; readonly entry: PlaceEntry } | null {
  const index = contentIndex(ctx.content);
  for (const need of baseBill(world, ctx, base)) {
    if (index.goods.get(need.goodType)?.atomics?.cultivate === undefined) continue;
    if (madeGoods().has(need.goodType)) continue;
    if (homeStockOf(world, ctx, player).exceeds(need.goodType, need.amount - 1)) continue;
    for (const line of linesByPriority(order)) {
      for (const entry of line.steps) {
        if (entry.kind !== 'place') continue;
        const type = buildingTypeByContentId(ctx.content, entry.building);
        if (type === undefined || !type.produces.includes(need.goodType)) continue;
        if (buildingEnabled(world, ctx, player, tribe, type.typeId)) return { type, entry };
      }
    }
  }
  return null;
}

type PlaceEntry = Extract<BuildOrderEntry, { kind: 'place' }>;

/**
 * A seat with no base puts one up at its {@link baselessCentre}, a seat the map starts with people alone
 * included. A paper naming a storage building stands that one at once; otherwise a warehouse takes the
 * headquarters' place (owner ruling), after the farm of a crop its bill takes and nobody grows
 * ({@link missingCropStep}). Every other step and lane waits meanwhile; the sites already open go on rising,
 * and at most {@link BASELESS_CONSTRUCTION_SITES} store sites among `sites` are open at a time.
 */
export function replaceMissingBase(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  owned: readonly Entity[],
  sites: readonly Entity[],
  order: BuildOrder,
): readonly PlayerCommand[] {
  const buildings = contentIndex(ctx.content).buildings;
  const storeSites = sites.filter(
    (e) => buildings.get(world.get(e, Building).buildingType)?.kind === BUILDING_KIND.storage,
  );
  if (storeSites.length >= BASELESS_CONSTRUCTION_SITES) return [];
  const tribe = playerPlacementTribes(world, player)?.[0];
  if (tribe === undefined) return [];
  const siege = seatSiege(world, ctx, terrain, player, owned);
  if (siege.attacked) return [];
  const centre = baselessCentre(world, ctx, terrain, player, owned);
  if (centre === null) return [];
  const place = (type: BuildingType, entry: PlaceEntry): PlaceCommand | null => {
    const spot = placementSpot(
      world,
      ctx,
      terrain,
      player,
      owned,
      centre,
      type,
      tribe,
      entry,
      siege.underFire,
      false,
    );
    return spot === null ? null : siteCommand(ctx, type, spot, tribe, player);
  };
  for (const paper of namedPapers(world, player)) {
    const type = buildings.get(paper.param);
    if (type?.kind !== BUILDING_KIND.storage) continue;
    const papered = place(type, BASE_REPLACEMENT_ENTRY);
    if (papered !== null) return [{ ...papered, paper }];
  }
  let made: ReadonlySet<number> | undefined;
  const madeGoods = (): ReadonlySet<number> => (made ??= goodsMadeBy(world, ctx, owned));
  const type = baseReplacementType(world, ctx, player, tribe, madeGoods);
  if (type === undefined) return []; // content without a warehouse expresses no replacement
  const crop = missingCropStep(world, ctx, player, order, type, tribe, madeGoods);
  const farm = crop === null ? null : place(crop.type, crop.entry);
  if (farm !== null) return [farm];
  if (!buildingEnabled(world, ctx, player, tribe, type.typeId)) return [];
  const warehouse = place(type, BASE_REPLACEMENT_ENTRY);
  return warehouse === null ? [] : [warehouse];
}
