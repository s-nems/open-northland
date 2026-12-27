import type { KeybindingAction } from '@open-northland/ui/keybindings';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import type { TipChip } from '@open-northland/ui/parts/tip-layer';
import type { HouseholdEffect } from '../../details-panel/model/index.js';
import type { SettlerHoverModel } from '../../hover-card/model.js';
import type { HoverCard } from '../hover-card.js';
import type { SettlerPanelActions } from '../settler-panel/actions.js';

/**
 * What the building panel's orders ask for. The owner checks the viewer's ownership before a command
 * leaves; the panel only decides which control was pressed.
 */
export interface BuildingPanelActions {
  /** Raise `building` to the `target` tier; the next one when omitted. */
  readonly upgrade: (building: number, target?: number) => void;
  readonly cancelUpgrade: (building: number) => void;
  /** Ask the player whether to raze the building named `name`, then raze it. */
  readonly demolish: (building: number, name: string) => void;
  /** Arm the planting of `building`'s rally flag: the next click on the ground plants or moves it. */
  readonly armRallyPoint: (building: number) => void;
  /** Take `building`'s rally flag away. */
  readonly clearRallyPoint: (building: number) => void;
  readonly setAlarm: (building: number, on: boolean) => void;
  /** Raise or call off the alarm in every shelter of `building`'s owner. */
  readonly setAlarmEverywhere: (building: number, on: boolean) => void;
  /** Stand `garrison` down from the tower and select them, so the next click sends them on. */
  readonly releaseGarrison: (building: number, garrison: readonly number[]) => void;
  /** Allow or forbid a household ware in every home of `player`. */
  readonly setHouseholdGoodUse: (player: number, effect: HouseholdEffect, allowed: boolean) => void;
  /** Keep `amount` units of `goodType` across every storehouse of `player`; zero keeps none. */
  readonly setStorageMinimum: (player: number, goodType: number, amount: number) => void;
  /** Mark or unmark `goodType` as priority in `building`, whose porters then fetch it. */
  readonly setStorePriority: (building: number, goodType: number, priority: boolean) => void;
  /** Open the storehouse `building` to the ally `other`, or close it to them. */
  readonly setStoreSharing: (building: number, other: number, shared: boolean) => void;
  /** Mark or unmark the construction site `building` for the builders to work first. False when the seat
   *  may not order it, which the tile must not echo. */
  readonly setConstructionPriority: (building: number, prioritized: boolean) => boolean;
  /** Light the temple `building`'s holy fire, or put it out. */
  readonly setTempleFire: (building: number, lit: boolean) => void;
}

/** The central windows the panel opens. */
export interface BuildingPanelWindows {
  /** The residents window, listing the people who could take `jobType`. */
  readonly residentsFor: (jobType: number) => void;
  /** Knowledge on the building type's entry. */
  readonly knowledge: (typeId: number) => void;
  /** The trade offer window for the own storehouse `house`; absent where no offer window is mounted. */
  readonly tradeOffer?: (house: number) => void;
}

/** What the panel reads besides its model. */
export interface BuildingPanelDeps {
  readonly plane: HTMLElement;
  readonly icons: GoodIconPainter;
  readonly tooltip: TipChip;
  /** The card a person's well shows while the cursor rests on it, the same card a settler opens in the world. */
  readonly hoverCard: HoverCard;
  /** The card of the person `id`, one object per person and snapshot. */
  readonly settlerHover: (id: number) => SettlerHoverModel | null;
  /** The view and selection presses the settler panel makes too. */
  readonly actions: Pick<
    SettlerPanelActions,
    'centre' | 'select' | 'show' | 'clearSelection' | 'withdrawTradeOffer'
  >;
  readonly building: BuildingPanelActions;
  readonly windows: BuildingPanelWindows;
  /** The key bound to `action`, as the player reads it. */
  readonly keyLabel: (action: KeybindingAction) => string;
  /** The owner's buildings of the shown one's type, ascending; an index read. */
  readonly buildingPeers: (building: number) => readonly number[];
}
