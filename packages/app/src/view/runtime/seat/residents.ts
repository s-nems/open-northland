import type { ContentSet } from '@open-northland/data';
import type { WorldSnapshot } from '@open-northland/sim';
import type { ViewerSeat } from '@open-northland/world/game/viewer-seat';
import {
  MEAD_GOOD_ID,
  type ResidentsProjectionContext,
  residentRows,
} from '../../../hud/tool-panel/residents/projection.js';
import type { ResidentRow } from '../../../hud/tool-panel/residents/rows.js';
import { memoBySnapshot } from '../../projections/index.js';

const NO_RESIDENTS: readonly ResidentRow[] = [];

/** The viewer's people as every window lists them, read once per snapshot. */
export interface SeatResidents {
  rows(snapshot: WorldSnapshot): readonly ResidentRow[];
  /** Names what each worker is set to make, which only the unit controls' panel can read. */
  setProducts(products: NonNullable<ResidentsProjectionContext['products']>): void;
}

export function createSeatResidents(deps: {
  readonly viewer: ViewerSeat;
  readonly content: ContentSet;
  readonly mapText: (stringId: number) => string | undefined;
  /** Moves when a technology answer lands, which a worker's products wait on. */
  readonly technologyVersion: () => number;
}): SeatResidents {
  const { viewer, content, mapText, technologyVersion } = deps;
  const meadGood = content.goods.find((good) => good.id === MEAD_GOOD_ID)?.typeId;
  let products: ResidentsProjectionContext['products'];
  return {
    rows: memoBySnapshot(
      (snapshot) => {
        const seat = viewer.seat();
        return seat === null
          ? NO_RESIDENTS
          : residentRows(snapshot, { localPlayer: seat, content, mapText, meadGood, products });
      },
      // A paused snapshot would otherwise never relist for the products or a late answer.
      () => viewer.version() + technologyVersion() + Number(products !== undefined),
    ),
    setProducts(next) {
      products = next;
    },
  };
}
