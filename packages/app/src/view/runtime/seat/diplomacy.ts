import type { MapRelationFlag } from '@open-northland/data';
import type { WorldSnapshot } from '@open-northland/sim';
import type { StoreSharingPartner } from '../../../hud/details-panel/model/index.js';
import type { DiplomacyMapNation } from '../../../hud/diplomacy-map/labels.js';
import type { DiplomacyPanelRow } from '../../../hud/dom/diplomacy-window/model.js';
import type { MetSeat } from '../../../hud/tool-panel/messages/index.js';
import type { DiplomacySimView } from '../../projections/diplomacy-rows.js';
import {
  diplomacyMapNations,
  diplomacyMetSeats,
  diplomacyPanelRows,
  memoBySnapshot,
  storeSharingPartners,
} from '../../projections/index.js';
import type { LocalSeat } from './local-seat.js';

/** The viewer's relations to the map's other seats, as each HUD part lists them. */
export interface SeatDiplomacy {
  /** The diplomacy window's rows. */
  rows(): readonly DiplomacyPanelRow[];
  /** The met seats the message centre follows. */
  metSeats(): readonly MetSeat[];
  /** The players a storehouse may be opened to. */
  sharingPartners(snapshot: WorldSnapshot): readonly StoreSharingPartner[];
  /** The nations the diplomacy map labels. */
  nations(): readonly DiplomacyMapNation[];
}

export function createSeatDiplomacy(deps: {
  readonly view: DiplomacySimView;
  readonly seat: LocalSeat;
  readonly rosterPlayers: readonly number[] | undefined;
  readonly relationFlags: readonly MapRelationFlag[] | undefined;
  readonly seatNameOf: ((player: number) => string | undefined) | undefined;
  readonly playerColourOf: ((player: number) => number) | undefined;
  readonly tribeOf: (player: number) => number;
  readonly goodLabelOf: (goodType: number) => string | undefined;
  readonly goodIdOf: (goodType: number) => string | undefined;
  readonly houseLabelOf?: (house: number) => string | undefined;
  readonly mapText: (stringId: number) => string | undefined;
}): SeatDiplomacy {
  const {
    view,
    seat,
    relationFlags,
    seatNameOf,
    playerColourOf,
    tribeOf,
    goodLabelOf,
    goodIdOf,
    houseLabelOf,
    mapText,
  } = deps;
  const roster = {
    rosterPlayers: deps.rosterPlayers ?? [],
    tribeOf,
    ...(relationFlags !== undefined ? { relationFlags } : {}),
    ...(seatNameOf !== undefined ? { seatNameOf } : {}),
    ...(playerColourOf !== undefined ? { playerColourOf } : {}),
  };
  const seen = () => ({ ...roster, localPlayer: seat.viewerPlayer(), observer: seat.viewer.wholeMap() });
  return {
    rows() {
      const canCommand = !seat.readOnly();
      return diplomacyPanelRows(view, {
        ...seen(),
        goodLabelOf,
        goodIdOf,
        ...(houseLabelOf !== undefined ? { houseLabelOf } : {}),
        mapText,
        canPay: canCommand,
        canDeclare: canCommand,
      });
    },
    metSeats: () => diplomacyMetSeats(view, seen()),
    sharingPartners: memoBySnapshot(
      () => storeSharingPartners(view, seen()),
      () => seat.viewer.version(),
    ),
    nations: () => diplomacyMapNations(view, seen()),
  };
}
