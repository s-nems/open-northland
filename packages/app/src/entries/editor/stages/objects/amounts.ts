import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type EditorTerrain, NO_OBJECT } from '@open-northland/editor/model';
import { authoredDepositUnits } from '../../../../game/sandbox/map-spawn.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { CatalogueEntry } from './catalogue.js';

/** How much each deposit of `terrain` holds, as the game sizes it from the deposit's level, and how many
 *  fish each shoal has: what „Zasoby złóż” writes beside them. */
export function depositAmounts(terrain: EditorTerrain, catalogue: readonly CatalogueEntry[]): AmountSource {
  const deposits = new Map(
    catalogue.filter((entry) => entry.level.kind === 'amount').map((entry) => [entry.kind.name, entry.kind]),
  );
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  return (range, visit) => {
    const { lanes, names } = terrain;
    for (let hy = range.y0; hy <= range.y1; hy++) {
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const node = hy * nodeWidth + hx;
        const type = lanes.objectType[node] ?? NO_OBJECT;
        const kind = type === NO_OBJECT ? undefined : deposits.get(names.objects[type] ?? '');
        if (kind !== undefined)
          visit(hx, hy, authoredDepositUnits(kind.highest, lanes.objectLevel[node] ?? 0, kind.states));
      }
    }
    for (const { hx, hy, count } of terrain.fish) {
      if (hx >= range.x0 && hx <= range.x1 && hy >= range.y0 && hy <= range.y1) visit(hx, hy, count);
    }
  };
}
