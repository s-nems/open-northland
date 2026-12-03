import { type BuildingHouse, houseOf } from '@open-northland/editor/objects';
import { element, setChildren, setHidden } from '../../../../hud/dom/parts/dom.js';
import { focusedKey, focusFirstKey } from '../../../controls/control-key.js';
import type { CatalogueEntry, OwnedEntry } from '../catalogue/entries.js';
import { inspectorRow } from '../inspector/parts.js';
import { type LookRowsDeps, lookRows } from './look-rows.js';

/** The look and stage „Postaw” puts a building up at, chosen per kind for as long as the stage is open. */
export interface PlacingLook {
  /** The choice of the kind shown, which the placing options hold. */
  readonly element: HTMLElement;
  /** Show the choice for `entry`; nothing for null and for a kind of no building. */
  show(entry: CatalogueEntry | null): void;
  /** The house a building of `entry` is placed as: the look and stage last chosen, else the entry's
   *  own; null for a kind of no building. */
  of(entry: CatalogueEntry): BuildingHouse | null;
  /** Place buildings of `entry` as `house` from now on, as Alt + click takes it off a building. */
  take(entry: OwnedEntry, house: BuildingHouse): void;
}

/** Whether `entry` places a building of a set. */
const isBuildingEntry = (entry: CatalogueEntry | null): entry is OwnedEntry & { house: BuildingHouse } =>
  entry?.thing === 'owned' && entry.house !== null;

/**
 * „Wygląd” and „Etap” of „Postaw” for the building kind shown: each kind keeps its own pick, so a wonder
 * placed at its ruin stays a ruin until the author picks again. `changed` hears every pick.
 */
export function createPlacingLook(deps: LookRowsDeps, changed: () => void): PlacingLook {
  const root = element('div', 'editor-objects__placing-look');
  const chosen = new Map<OwnedEntry, BuildingHouse>();
  let shown: (OwnedEntry & { house: BuildingHouse }) | null = null;
  function draw(): void {
    const nodes =
      shown === null
        ? []
        : lookRows(
            deps,
            chosen.get(shown) ?? shown.house,
            (next) => {
              if (shown === null) return;
              chosen.set(shown, houseOf(next));
              draw();
              changed();
            },
            inspectorRow,
          );
    const key = focusedKey(root);
    setChildren(root, nodes);
    setHidden(root, nodes.length === 0);
    if (key !== null) focusFirstKey(root, [key], root);
  }
  return {
    element: root,
    show(entry) {
      shown = isBuildingEntry(entry) ? entry : null;
      draw();
    },
    of: (entry) => (isBuildingEntry(entry) ? (chosen.get(entry) ?? entry.house) : null),
    take(entry, house) {
      if (entry.house === null || house.set !== entry.house.set) return;
      chosen.set(entry, houseOf(house));
      if (entry === shown) draw();
    },
  };
}
