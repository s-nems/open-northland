import type { PersonEquipment } from '@open-northland/data/map-format';
import { equipmentOfJob, equipmentWith, heldAt } from '@open-northland/editor/objects';
import { element, setChildren, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { focusedKey, focusFirstKey } from '../../../shell/control-key.js';
import type { CatalogueEntry, OwnedEntry } from '../catalogue.js';
import { type EquipmentBlockDeps, type EquipmentHolder, equipmentBlock } from './equipment.js';

/** The goods „Postaw” gives each person it places, chosen per kind for as long as the stage is open. */
export interface PlacingEquipment {
  /** The choice of the kind shown, which the placing options hold. */
  readonly element: HTMLElement;
  /** Show the choice for `entry`; nothing for null, for a kind of no person and for one that holds
   *  nothing. */
  show(entry: CatalogueEntry | null): void;
  /** The goods a person of `entry` is placed with; undefined for none and for a kind of no person. */
  of(entry: CatalogueEntry): PersonEquipment | undefined;
  /** Place people of `entry` with `equipment` from now on, as Alt + click takes it off a person; the
   *  goods the kind's trade may not hold are left out. */
  take(entry: OwnedEntry, equipment: PersonEquipment | undefined): void;
}

const isPerson = (entry: CatalogueEntry | null): entry is OwnedEntry =>
  entry?.thing === 'owned' && entry.kind === 'person';

/** The equipment choice of „Postaw”, the block of a placed person's properties for the armed kind. Each
 *  kind keeps its own goods, so a soldier's never reach a kind that cannot hold them. */
export function createPlacingEquipment(deps: EquipmentBlockDeps): PlacingEquipment {
  const root = element('div', 'editor-objects__kit');
  const chosen = new Map<OwnedEntry, PersonEquipment>();
  let shown: OwnedEntry | null = null;
  const keep = (entry: OwnedEntry, equipment: PersonEquipment | undefined): void => {
    if (equipment === undefined) chosen.delete(entry);
    else chosen.set(entry, equipment);
  };
  const holderOf = (entry: OwnedEntry): EquipmentHolder => {
    const equipment = chosen.get(entry);
    return {
      jobs: [entry.slug],
      held: (place) => ({ kind: 'same', good: heldAt(equipment, place) }),
      carried: equipment?.misc?.length ?? 0,
      pick(place, good) {
        keep(entry, equipmentWith(chosen.get(entry), place, good));
        draw();
      },
    };
  };
  function draw(): void {
    const nodes = shown === null ? [] : equipmentBlock(deps, holderOf(shown));
    const key = focusedKey(root);
    setChildren(root, nodes);
    setHidden(root, nodes.length === 0);
    if (key !== null) focusFirstKey(root, [key], root);
  }
  return {
    element: root,
    show(entry) {
      shown = isPerson(entry) ? entry : null;
      draw();
    },
    of: (entry) => (isPerson(entry) ? chosen.get(entry) : undefined),
    take(entry, equipment) {
      keep(entry, equipmentOfJob(equipment, entry.slug, deps.choices.equipment.holds));
      if (entry === shown) draw();
    },
  };
}
