import type { UiCue } from '@open-northland/audio';
import type { UiString } from '@open-northland/content/gui/gfx';
import type { NeedKind, TradeOfferChoice } from '@open-northland/sim';
import type { KeybindingAction } from '@open-northland/ui/keybindings';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import type { TipChip } from '@open-northland/ui/parts/tip-layer';
import type { EquipSlotRef } from '../../details-panel/model/index.js';
import type { HudControls } from '../../highlights.js';
import type { BuildingHoverModel } from '../../hover-card/model.js';
import type { ResidentRow } from '../../tool-panel/residents/rows.js';
import type { HoverCard } from '../hover-card.js';
import type { OrdersPress } from '../selection-panel.js';
import type { TradeWindow } from '../trade-window/window.js';

/** A player trade offer to post at a finished storehouse, in the poster's view. */
export interface TradeOfferPostSpec {
  readonly giveGood: number;
  readonly giveAmount: number;
  readonly takeGood: number;
  readonly takeAmount: number;
  /** Full exchanges; 0 means unlimited. */
  readonly count: number;
}

/** One import mark to set or clear: `goodType` carried into `house`. */
export interface TradeMarkChange {
  readonly house: number;
  readonly goodType: number;
  readonly on: boolean;
}

/**
 * What the settler panel's controls ask for. The owner checks the viewer's ownership and the sim's
 * gates before a command leaves; the panel only decides which control was pressed.
 */
export interface SettlerPanelActions {
  readonly centre: (id: number) => void;
  /** Centre the view on a half-cell node id: a lost settler's refused goal. */
  readonly centreNode: (node: number) => void;
  /** Keep the view on this person, or stop. */
  readonly toggleFollow: (id: number) => void;
  /** A link: the workplace, the home, the spouse or the child. */
  readonly select: (id: number) => void;
  /** Select this entity and bring it into view: a browse chevron, a trade stop's house. */
  readonly show: (id: number) => void;
  /** A double click on the trade: select every peer as a group. */
  readonly selectGroup: (ids: readonly number[]) => void;
  readonly clearSelection: () => void;
  /** Open the action ring for the settler around the press (the medallion, a right click on the
   *  portrait); the panel steps aside while the ring is up. */
  readonly openOrders: (id: number, press: OrdersPress) => void;
  /** Close the action ring or its profession list, if either is up. */
  readonly closeOrders: () => void;
  /** Open the profession list for the settler without the ring (the medallion beside the orders one). */
  readonly openProfessions: (id: number) => void;
  readonly rename: (id: number, name: string) => void;
  /** `queued` is a Shift press, which lines the order up behind the settler's current one. */
  readonly orderNeed: (id: number, need: NeedKind, queued: boolean) => void;
  readonly assignWorkplace: (id: number) => void;
  readonly unassignWorkplace: (id: number) => void;
  /** Arm the pick of a posted worker's flag, as the ring's "Assign Work Area" does. */
  readonly assignWorkArea: (id: number) => void;
  readonly clearWorkArea: (id: number) => void;
  /** End a builder's road or wall run. */
  readonly endBuildRun: (id: number) => void;
  readonly assignHome: (id: number) => void;
  readonly unassignHome: (id: number) => void;
  /** Send the person to find the nearest partner and wed. */
  readonly marry: (id: number) => void;
  /** Arm the pick of the vehicle to ride, as the ring's "Assign Vehicle" does. */
  readonly assignVehicle: (id: number) => void;
  readonly leaveVehicle: (id: number) => void;
  readonly equip: (id: number, ref: EquipSlotRef) => void;
  readonly unequip: (id: number, ref: EquipSlotRef) => void;
  readonly setProductionCount: (id: number, goodType: number, count: number) => void;
  /** "Only this product": this one never stops, every other product or gathered good stops. */
  readonly onlyProduct: (id: number, goodType: number) => void;
  readonly setStance: (id: number, mode: number) => void;
  readonly setRegeneration: (id: number, allowed: boolean) => void;
  readonly attachTradeHouse: (id: number) => void;
  readonly detachTradeHouse: (id: number, house: number) => void;
  /** Arm the pick of the ship to pin to the trader's route. */
  readonly pinTradeShip: (id: number) => void;
  readonly unpinTradeShip: (id: number) => void;
  /** Set or clear import marks on the trader's route, in order, as one press. */
  readonly setTradeMarks: (id: number, changes: readonly TradeMarkChange[]) => void;
  /** The fill ceiling and source reserve of an existing mark, in units (`TRADE_LIMIT_NONE`: none). */
  readonly setTradeImportLimits: (
    id: number,
    house: number,
    goodType: number,
    upTo: number,
    keep: number,
  ) => void;
  /** Trade on `offer` of the foreign stop, or clear the choice with null. */
  readonly setTradeOffer: (id: number, offer: TradeOfferChoice | null) => void;
  /** Load at the own storehouse `house` out of its whole settlement, or out of the house alone. */
  readonly setTradeSettlement: (id: number, house: number, on: boolean) => void;
  /** The chosen offer's give reserve and take ceiling, in units (`TRADE_LIMIT_NONE`: none). */
  readonly setTradeAgreementLimits: (id: number, giveKeep: number, takeUpTo: number) => void;
  /** Post a trade offer at the seat's finished storehouse `house`. */
  readonly postTradeOffer: (house: number, spec: TradeOfferPostSpec) => void;
  /** Withdraw player trade offer `offer` from the seat's storehouse `house`. */
  readonly withdrawTradeOffer: (house: number, offer: number) => void;
}

/** What the panel reads besides its model. */
export interface SettlerPanelDeps {
  readonly uiString: UiString;
  readonly plane: HTMLElement;
  /** Where the orders medallion is marked for a script highlight. */
  readonly highlights: HudControls;
  readonly actions: SettlerPanelActions;
  /** The person the view follows, or null; read every frame, as the player's own pan ends it. */
  readonly followed: () => number | null;
  readonly icons: GoodIconPainter;
  /** The seat's people, for browsing the trade; read on a selection change and at most every few
   *  seconds, never per tick. */
  readonly residents: () => readonly ResidentRow[];
  /** Whether the person may be given another trade: the ring's and the hotkey's gate, read when the
   *  model changes. */
  readonly mayChangeProfession: (id: number) => boolean;
  /** The player-facing label of a hotkey's current binding, for the orders and profession tooltips. */
  readonly keyLabel: (action: KeybindingAction) => string;
  /** The card the workplace link shows while the cursor rests on it. */
  readonly hoverCard: HoverCard;
  /** The cursor-following chip every control's tooltip shows in after the tip layer's delay, and a
   *  stat line's numbers at once while the cursor is over it. */
  readonly tooltip: TipChip;
  readonly buildingHover: (id: number) => BuildingHoverModel | null;
  /** Wall clock in ms, the peer list's refresh cadence. */
  readonly now: () => number;
  /** The GUI click a press that only opens a surface makes. */
  readonly cue: (cue: UiCue) => void;
  /** The trade window the Trade section's configure button opens; one for every panel. */
  readonly tradeWindow: TradeWindow;
}
