import { EQUIP_MISC_PLACES, type EquipCategory } from '@open-northland/data';
import {
  ofNoPeople,
  PERSON_EQUIPMENT_SLOTS,
  type PersonEquipmentSlot,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { type EquipmentPlace, heldAt, type OwnedUnit, setEquipment } from '@open-northland/editor/objects';
import type { GoodIconPainter } from '../../../../../hud/dom/good-art.js';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { NamedSlug, PlayerChoices } from '../../players/choices.js';
import { countedLabel } from '../../players/context.js';

type Person = Extract<OwnedUnit, { kind: 'person' }>;

/** The keys of the block's pickers, which the keyboard finds again once they are drawn anew. */
const KEY = 'unit.equipment';
/** The dropdown entry that empties a place. */
const NONE = '';

/** The game's name of each slot, as its equipment window shows it. */
const SLOT_WORDS: Readonly<
  Record<PersonEquipmentSlot, keyof ReturnType<typeof messages>['hud']['equipmentSlots']>
> = {
  armor: 'armor',
  boots: 'boots',
  tool: 'tools',
};

export interface EquipmentBlockDeps {
  readonly words: EditorMessages;
  readonly choices: PlayerChoices;
  readonly goodIcons: GoodIconPainter;
  readonly script: () => ScriptDocument;
  /** Put `next` in place as one undo step of `unit`'s equipment. */
  readonly commit: (next: ScriptDocument, unit: Person) => void;
}

/**
 * „Wyposażenie” of a placed person: a line naming the weapon his trade gives or why he holds none, a
 * picker per slot his trade may fill with the goods it may hold there, each by the game's icon and name,
 * and the four carried places, „brak” emptying one. Nothing for a man of no people; a note alone for a
 * person who holds nothing, a woman or a child.
 */
export function equipmentBlock(deps: EquipmentBlockDeps, unit: Person): HTMLElement[] {
  if (ofNoPeople(unit.tribe, unit.job)) return [];
  const own = deps.words.objects.properties.equipment;
  const slotNames = messages().hud.equipmentSlots;
  const { equipment } = deps.choices;
  const held = (slot: EquipCategory) => equipment.held(unit.job, slot);
  const title = countedLabel(own.title);
  // A slot the trade fills shows, and one holding a good it may not hold, so it can be emptied.
  const slots = PERSON_EQUIPMENT_SLOTS.filter(
    (slot) => held(slot).length > 0 || heldAt(unit.equipment, slot) !== null,
  );
  const carried = held('misc');
  const carries = carried.length > 0 || unit.equipment?.misc !== undefined;
  if (slots.length === 0 && !carries) return [title, note(own.nothing)];

  const pick = (place: EquipmentPlace, caption: string, goods: readonly NamedSlug[]) => {
    const good = heldAt(unit.equipment, place);
    // A good the trade may not hold, a map's own, stays shown until it is changed.
    const kept = good !== null && !goods.some((each) => each.slug === good);
    const control = dropdownControl<string>({
      label: caption,
      className: 'on-res-select',
      entries: [
        { id: NONE, label: own.none },
        ...goods.map(({ slug, name }) => ({ id: slug, label: name, goodId: slug })),
        ...(kept ? [{ id: good, label: deps.choices.name('good', good) ?? good, goodId: good }] : []),
      ],
      active: good ?? NONE,
      icons: deps.goodIcons,
      onPick: (id) => deps.commit(setEquipment(deps.script(), unit.id, place, id === NONE ? null : id), unit),
    });
    control.button.setAttribute(KEY_ATTRIBUTE, `${KEY}.${place}`);
    return control.root;
  };

  const nodes: HTMLElement[] = [title, note(weaponLine(deps, unit))];
  for (const slot of slots) {
    const caption = slotNames[SLOT_WORDS[slot]];
    nodes.push(field(caption, pick(slot, caption, held(slot))));
  }
  if (carries) {
    // One place past the goods carried, so the next one takes the first free place.
    const places = Math.min((unit.equipment?.misc?.length ?? 0) + 1, EQUIP_MISC_PLACES);
    const pickers: HTMLElement[] = [];
    for (let place = 0; place < places; place++) {
      pickers.push(pick(place, formatMessage(own.place, { number: place + 1 }), carried));
    }
    const list = element('div', 'editor-objects__carried');
    list.append(...pickers);
    nodes.push(field(slotNames.misc, list));
  }
  return nodes;
}

/** What the person holds in the weapon slot without a pick: his class weapon, or why none. */
function weaponLine(deps: EquipmentBlockDeps, unit: Person): string {
  const own = deps.words.objects.properties.equipment;
  switch (deps.choices.equipment.wearer(unit.job)) {
    case 'hero':
      return own.hero;
    case 'civilian':
      return own.civilian;
    case 'fighter': {
      const weapon = deps.choices.equipment.classWeapon(unit.job);
      return weapon === undefined ? own.bareHanded : formatMessage(own.weapon, { weapon: weapon.name });
    }
  }
}

function note(text: string): HTMLElement {
  const line = element('p', 'editor-note');
  write(line, text);
  return line;
}

function field(caption: string, control: HTMLElement): HTMLElement {
  const row = element('div', 'editor-objects__field');
  const label = element('span', 'editor-objects__caption');
  write(label, caption);
  row.append(label, control);
  return row;
}
