import {
  EQUIP_MISC_PLACES,
  type EquipCategory,
  PERSON_EQUIPMENT_SLOTS,
  type PersonEquipmentSlot,
} from '@open-northland/data';
import {
  type EquipmentPlace,
  type OwnedUnit,
  type SharedGood,
  setEquipment,
  sharedAt,
} from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { element } from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { NamedSlug, PlayerChoices } from '../../../units/choices.js';
import { countedLabel } from '../../../units/list.js';
import { inspectorRow } from '../inspector/parts.js';

export type Person = Extract<OwnedUnit, { kind: 'person' }>;

/** The keys of the block's pickers, which the keyboard finds again once they are drawn anew. */
const KEY = 'unit.equipment';
/** The dropdown entry that empties a place. */
const NONE = '';
/** The dropdown entry a place shows where the people hold different goods; no good's slug has a star. */
const MIXED = '*mixed*';
/** What the block picks: a slot, or the carried places. */
type Category = Extract<EquipCategory, PersonEquipmentSlot | 'misc'>;
/** The categories in the order the block lists them, the carried places last. */
export const EQUIPMENT_CATEGORIES: readonly Category[] = [...PERSON_EQUIPMENT_SLOTS, 'misc'];

/** The game's name of each slot, as its equipment window shows it. */
const SLOT_WORDS: Readonly<Record<Category, keyof ReturnType<typeof messages>['hud']['equipmentSlots']>> = {
  armor: 'armor',
  boots: 'boots',
  tool: 'tools',
  misc: 'misc',
};

/** What a block of „Wyposażenie” offers and draws goods with: who may hold what, the goods' names and
 *  their icons. */
export interface EquipmentContent {
  readonly choices: Pick<PlayerChoices, 'equipment' | 'name'>;
  readonly goodIcons: GoodIconPainter;
}

export interface EquipmentBlockDeps extends EquipmentContent {
  readonly words: EditorMessages;
}

/** Whom a block of „Wyposażenie” equips: one placed person, the kind „Postaw” places, or the people of a
 *  selection. */
export interface EquipmentHolder {
  /** Their trades, each once. */
  readonly jobs: readonly string[];
  /** How many of them it stands for, which the title counts; none for one person or a kind. */
  readonly count?: number;
  /** What they hold at `place`. */
  held(place: EquipmentPlace): SharedGood;
  /** How many carried places the most laden of them fills. */
  readonly carried: number;
  /** The note shown where none of them may hold anything; nothing at all without it. */
  readonly empty?: string;
  /** Give each of them `good` at `place`, or empty it with null. */
  pick(place: EquipmentPlace, good: string | null): void;
}

/**
 * „Wyposażenie”: the weapon, a soldier's picker where one stands for him and otherwise a line naming the
 * class weapon or why there is none, unless `weaponLine` leaves it to a list above; a picker per slot every
 * one of the trades may fill with the goods all of them may hold there, each by the game's icon and name,
 * and the four carried places, „brak” emptying one. A place where the people differ shows „różne”, and
 * one line names the slots only some of them may fill. Untitled, the block leaves its title to the
 * panel it stands in.
 */
export function equipmentBlock(
  deps: EquipmentBlockDeps,
  holder: EquipmentHolder,
  {
    titled = true,
    weapon,
    weaponLine = true,
  }: { readonly titled?: boolean; readonly weapon?: HTMLElement | null; readonly weaponLine?: boolean } = {},
): HTMLElement[] {
  const own = deps.words.objects.properties.equipment;
  const slotNames = messages().hud.equipmentSlots;
  const { equipment } = deps.choices;
  const { jobs } = holder;
  const heading = countedLabel(own.title, holder.count);
  const title = titled ? [heading] : [];
  /** The goods every trade may hold in `slot`, in the order the first trade lists them. */
  const shared = (slot: Category): readonly NamedSlug[] => {
    const [first, ...others] = jobs;
    if (first === undefined) return [];
    return equipment
      .held(first, slot)
      .filter(({ slug }) =>
        others.every((job) => equipment.held(job, slot).some((each) => each.slug === slug)),
      );
  };
  const keeps = (place: EquipmentPlace): boolean => {
    const held = holder.held(place);
    return held.kind === 'same' && held.good !== null;
  };
  // A slot shows where every trade may fill it, and where all hold the same good, so it can be emptied.
  const slots = PERSON_EQUIPMENT_SLOTS.filter((slot) => shared(slot).length > 0 || keeps(slot));
  const carried = shared('misc');
  const carries = carried.length > 0 || holder.carried > 0;
  const shown = new Set<Category>([...slots, ...(carries ? (['misc'] as const) : [])]);
  const absent = EQUIPMENT_CATEGORIES.filter(
    (slot) => !shown.has(slot) && jobs.some((job) => equipment.held(job, slot).length > 0),
  );
  const absentLine =
    absent.length === 0
      ? []
      : [
          noteLine(
            formatMessage(own.notShared, {
              slots: absent.map((slot) => slotNames[SLOT_WORDS[slot]]).join(deps.words.shell.listJoiner),
            }),
          ),
        ];
  const picked = weapon === undefined || weapon === null ? [] : [weapon];
  if (shown.size === 0) {
    if (absentLine.length > 0) return [...title, ...picked, ...absentLine];
    if (holder.empty === undefined) return picked.length === 0 ? [] : [...title, ...picked];
    return [...title, ...picked, noteLine(holder.empty)];
  }

  const pick = (place: EquipmentPlace, caption: string, goods: readonly NamedSlug[]) => {
    const held = holder.held(place);
    const good = held.kind === 'same' ? held.good : null;
    // A good the trades may not hold, a map's own, stays shown until it is changed.
    const kept = good !== null && !goods.some((each) => each.slug === good);
    const entries: DropdownChoice<string>[] = [
      ...(held.kind === 'mixed' ? [{ id: MIXED, label: own.mixed, disabled: true }] : []),
      { id: NONE, label: own.none },
      ...goods.map(({ slug, name }) => ({ id: slug, label: name, goodId: slug })),
      ...(kept ? [{ id: good, label: deps.choices.name('good', good) ?? good, goodId: good }] : []),
    ];
    const control = dropdownControl<string>({
      label: caption,
      className: 'on-res-select',
      entries,
      active: held.kind === 'mixed' ? MIXED : (good ?? NONE),
      icons: deps.goodIcons,
      onPick: (id) => {
        if (id !== MIXED) holder.pick(place, id === NONE ? null : id);
      },
    });
    control.button.setAttribute(KEY_ATTRIBUTE, `${KEY}.${place}`);
    return control.root;
  };

  const [job] = jobs;
  const nodes: HTMLElement[] = [...title];
  if (picked.length > 0) nodes.push(...picked);
  else if (weaponLine && jobs.length === 1 && job !== undefined) nodes.push(noteLine(weaponNote(deps, job)));
  for (const slot of slots) {
    const caption = slotNames[SLOT_WORDS[slot]];
    nodes.push(inspectorRow(caption, [pick(slot, caption, shared(slot))]));
  }
  if (carries) {
    // One place past the goods carried, so the next one takes the first free place.
    const places = Math.min(holder.carried + 1, EQUIP_MISC_PLACES);
    const pickers: HTMLElement[] = [];
    for (let place = 0; place < places; place++) {
      pickers.push(pick(place, formatMessage(own.place, { number: place + 1 }), carried));
    }
    const list = element('div', 'editor-objects__carried');
    list.append(...pickers);
    nodes.push(inspectorRow(slotNames.misc, [list]));
  }
  nodes.push(...absentLine);
  return nodes;
}

/** Whom a block equips: `people` of `script`, a man of no people left out as no pick would write him
 *  whole, `empty` said where none may hold anything; each pick is put in place by `commit`. Null where
 *  nobody is left. */
export function peopleHolder(
  people: readonly Person[],
  choices: Pick<PlayerChoices, 'jobOf'>,
  empty: string,
  script: () => ScriptDocument,
  commit: (next: ScriptDocument) => void,
): EquipmentHolder | null {
  const equipped = people.flatMap((person) => (person.noPeople === true ? [] : [person]));
  if (equipped.length === 0) return null;
  const ids = new Set(equipped.map((person) => person.id));
  const held = equipped.map((person) => person.equipment);
  return {
    jobs: [...new Set(equipped.flatMap((person) => choices.jobOf(person) ?? []))],
    ...(people.length > 1 ? { count: equipped.length } : {}),
    held: (place) => sharedAt(held, place),
    carried: Math.max(...held.map((each) => each?.misc?.length ?? 0)),
    empty,
    pick: (place, good) => commit(setEquipment(script(), ids, place, good)),
  };
}

/** What the person holds as a weapon where no picker shows it: his class weapon, or why none. */
function weaponNote(deps: EquipmentBlockDeps, job: string): string {
  const own = deps.words.objects.properties.equipment;
  switch (deps.choices.equipment.wearer(job)) {
    case 'hero':
      return own.hero;
    case 'civilian':
      return own.civilian;
    case 'fighter': {
      const weapon = deps.choices.equipment.classWeapon(job);
      return weapon === undefined ? own.bareHanded : formatMessage(own.weapon, { weapon: weapon.name });
    }
  }
}
