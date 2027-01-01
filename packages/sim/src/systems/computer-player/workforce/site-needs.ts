import { Stockpile, UnderConstruction } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { HalfCellNode } from '../../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import type { SystemContext } from '../../context.js';
import { interactionCell } from '../../settlers/targets/index.js';
import { type GoodsSearchLimit, goodsSearchLimitAt } from '../../signposts/reach.js';
import { constructionBillOf, stockAtBuildings } from '../../stores/index.js';

/** What one construction site of a seat with no base still waits on. */
export interface SiteNeeds {
  /** The bill goods not delivered yet, with the recipe inputs of the {@link lacking} ones. */
  readonly open: ReadonlySet<number>;
  /** The open goods that the stock its builders can fetch does not cover. */
  readonly lacking: ReadonlySet<number>;
  /** Where its builders find goods; null where signposts are off. */
  readonly search: GoodsSearchLimit | null;
  readonly cell: NodeId;
}

/**
 * The {@link SiteNeeds} of `site`. Only stock inside the builders' goods search counts, which spends ground
 * resistance: a heap past it is as good as none until a signpost reaches it.
 */
export function siteNeeds(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  owned: readonly Entity[],
  site: Entity,
): SiteNeeds {
  const cell = interactionCell(world, ctx, terrain, site);
  const search = goodsSearchLimitAt(
    world,
    ctx.content,
    terrain,
    player,
    terrain.xOf(cell),
    terrain.yOf(cell),
  );
  const finds = (node: NodeId): boolean => search === null || search.allowsNode(node);
  const sources = owned.filter(
    (e) => e === site || (!world.has(e, UnderConstruction) && finds(interactionCell(world, ctx, terrain, e))),
  );
  const stock = stockAtBuildings(
    world,
    player,
    sources,
    (at: HalfCellNode) => terrain.inBounds(at.hx, at.hy) && finds(terrain.nodeAt(at.hx, at.hy)),
  );
  const held = world.tryGet(site, Stockpile)?.amounts;
  const goods = contentIndex(ctx.content).goods;
  const open = new Set<number>();
  const lacking = new Set<number>();
  for (const line of constructionBillOf(world, ctx, site)) {
    if ((held?.get(line.goodType) ?? 0) >= line.amount) continue;
    open.add(line.goodType);
    // `stock` counts the site's own pile, so it is weighed against the whole line.
    if ((stock.get(line.goodType) ?? 0) >= line.amount) continue;
    lacking.add(line.goodType);
    for (const input of goods.get(line.goodType)?.productionInputs ?? []) {
      open.add(input.goodType);
      if ((stock.get(input.goodType) ?? 0) < input.amount) lacking.add(input.goodType);
    }
  }
  return { open, lacking, search, cell };
}
