import { compareLabels } from '@open-northland/i18n';
import { entityById, type WorldSnapshot } from '@open-northland/sim';
import { buildingDef, buildingTitle } from '@open-northland/world/game/names';
import {
  buildingTypeOf,
  builtFractionOf,
  customRulesIn,
  isBuilding,
  type SnapshotEntity,
  storageCapacityFactorOf,
  storeSharedWithOf,
} from '@open-northland/world/game/snapshot/index';
import { pickableSeat } from '@open-northland/world/game/viewer-seat';
import { healthBar, pct } from '../details-panel/model/bars.js';
import { constructionBillRows, stockRows } from '../details-panel/model/building-materials.js';
import type { BuildingDef, BuildingStockContext } from '../details-panel/model/context.js';
import type { BuildingHoverModel, HoverCardRow, HoverOwner } from './model.js';
import { foreignOwner, type HoverOwnerContext } from './owner.js';

/**
 * What the cursor card over a building says. Original behavior: the engine draws a tooltip overlay for
 * the house under the cursor with its name, its construction or upgrade state as a percentage, and one
 * line per good it holds, sorted by the localized good name; goods at zero are left out. A site's lines
 * additionally carry what the bill still needs, which the original leaves to its own window. Owner rules:
 * every building shows its health, whoever reads it; another seat's building, ally or enemy, also names
 * its owner and keeps its goods and bill to itself, but for a storehouse its owner opened to the viewer.
 */

export interface BuildingHoverContext extends BuildingStockContext, HoverOwnerContext {}

/** The card's model for the building under the cursor, or null when `entityId` is not a building. */
export function buildingHoverModel(
  snapshot: WorldSnapshot,
  entityId: number,
  ctx: BuildingHoverContext,
): BuildingHoverModel | null {
  const ent = entityById(snapshot, entityId);
  if (ent === undefined || !isBuilding(ent)) return null;
  const typeId = buildingTypeOf(ent);
  const def = buildingDef(ctx, typeId);
  const site = ent.components.UnderConstruction !== undefined;
  const foreign = foreignOwner(ent, ctx);
  const seat = pickableSeat(ctx.viewer);
  const sharesStore = foreign !== null && seat !== null && (storeSharedWithOf(ent) & (1 << seat)) !== 0;
  const owner: HoverOwner | null = sharesStore ? { ...foreign, sharesStore } : foreign;
  return {
    kind: 'building',
    entityId,
    title: buildingTitle(ctx, typeId),
    state: hoverState(ent),
    owner,
    health: healthBar(ent),
    rows:
      owner !== null && !sharesStore
        ? []
        : sortByLabel(
            site
              ? billRows(ctx, def, ent, customRulesIn(snapshot).buildingCostFactor)
              : held(ctx, def, ent, storageCapacityFactorOf(snapshot)),
          ),
  };
}

function hoverState(ent: SnapshotEntity): BuildingHoverModel['state'] {
  if (ent.components.UnderConstruction === undefined) return null;
  const kind = ent.components.Upgrading !== undefined ? 'upgrade' : 'construction';
  return { kind, pct: pct(builtFractionOf(ent)) };
}

/** A site lists its bill, delivered against needed, since its hold carries materials rather than wares. */
function billRows(
  ctx: BuildingStockContext,
  def: BuildingDef | undefined,
  ent: SnapshotEntity,
  costFactor: number,
): HoverCardRow[] {
  return constructionBillRows(ctx, def, ent, costFactor).map((row) => ({
    label: row.label,
    amount: row.delivered,
    needed: row.needed,
    ...(row.goodId !== undefined ? { goodId: row.goodId } : {}),
  }));
}

/** A standing building lists what it actually holds; an empty slot is no line, as in the original. The
 *  original also marks the lines of the goods the house consumes as inbound. */
function held(
  ctx: BuildingStockContext,
  def: BuildingDef | undefined,
  ent: SnapshotEntity,
  storageFactor: number,
): HoverCardRow[] {
  return stockRows(ctx, def, storageFactor, ent.components.Stockpile, ent.components.ProductionBonus)
    .filter((row) => row.amount > 0)
    .map((row) => ({
      label: row.label,
      amount: row.amount,
      ...(row.goodId !== undefined ? { goodId: row.goodId } : {}),
      ...(row.input ? { input: true } : {}),
    }));
}

/** The original's order: the localized good name, so one store's lines never swap places mid-work. */
function sortByLabel(rows: HoverCardRow[]): HoverCardRow[] {
  const compare = compareLabels();
  return rows.sort((a, b) => compare(a.label, b.label));
}
