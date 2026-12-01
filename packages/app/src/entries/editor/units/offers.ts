import { type ScriptDocument, type Seat, tradeAgreementCount } from '@open-northland/data/map-format';
import {
  addOffer,
  type BuildingsGroup,
  NEW_OFFER,
  OFFER_AMOUNTS,
  OFFER_LIMIT,
  type Offer,
  offersOf,
  removeOffer,
  type SeatControl,
  seatControl,
  setOffer,
} from '@open-northland/editor/players';
import type { GoodIconPainter } from '../../../hud/dom/good-art.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../i18n/index.js';
import { createStepper, type StepperRange } from '../controls/stepper.js';
import { focusedKey, focusFirstKey, KEY_ATTRIBUTE } from '../shell/control-key.js';
import { createNote } from '../shell/note.js';
import { countedLabel, groupTitle, noteLine } from '../stages/players/context.js';
import { listHead } from './list.js';

type SeatEntry = ScriptDocument['seats'][number];
type Building = Extract<ScriptDocument['units'][number], { kind: 'building' }>;

/** The key of „Dodaj ofertę w budynku…”, which an undo of an offer's step hands the keyboard to. */
export const ADD_OFFER_KEY = 'offers.add';
/** An offer's amounts step one by one. */
const AMOUNT: StepperRange = { ...OFFER_AMOUNTS, step: 1 };
/** The controls under which the game trades at the seat's buildings: those of a computer. */
const TRADING_CONTROLS: ReadonlySet<SeatControl> = new Set<SeatControl>(['computer', 'mapAi']);

/** The key of the first amount of the last offer of building `id`'s group in `script`. */
function newOfferKey(script: ScriptDocument, id: string): string | null {
  const unit = script.units.find((each) => each.id === id);
  const group = script.groups.find((each) => unit?.kind === 'building' && each.id === unit.group);
  if (group?.kind !== 'buildings') return null;
  return `offers.${group.id}.${(group.trades?.length ?? 0) - 1}.giveAmount.count`;
}

/** A good an offer may give or take: its slug and its name, with the slug as a detail where another
 *  good has the same name. */
export interface OfferGood {
  readonly slug: string;
  readonly name: string;
  readonly detail?: string;
}

/** What the block „Oferty handlowe” reads and does. */
export interface OffersDeps {
  readonly words: EditorMessages;
  /** The script of the main map or the sub-map the stage edits, as it stands. */
  readonly script: () => ScriptDocument;
  /** Put `next`, an edit of the offers at a building of `seat`, in place as one undo step. */
  readonly commit: (seat: Seat, next: ScriptDocument) => void;
  readonly goods: readonly OfferGood[];
  readonly goodIcons: GoodIconPainter;
  /** A placed building by the game's name of its type. */
  readonly buildingName: (building: Building) => string;
  /** Whether the game trades at `building`: a vehicle's house stands on the map as its vehicle. */
  readonly trades: (building: Building) => boolean;
  /** A seat's control in the words the lobby shows for it. */
  readonly controlName: (control: SeatControl) => string;
  /** Say `text` beside the control of key `at` until the next edit; what is said there. */
  tell(at: string, text: string): void;
  told(at: string): string;
}

/** Whose offers the block lists: every building of player `seat`, or `building` alone, of that player. */
export type OfferScope =
  | { readonly seat: SeatEntry; readonly building?: undefined }
  | { readonly seat: SeatEntry; readonly building: Building };

/** The block „Oferty handlowe” of a player's start detail or of a building's properties. */
export interface OffersBlock {
  readonly element: HTMLElement;
  show(script: ScriptDocument, scope: OfferScope): void;
}

/**
 * „Oferty handlowe”: the offers a merchant finds at the
 * player's buildings, or at one building, a card per group of buildings that holds them, each offer one
 * frame „kupiec oddaje [10] × [Drewno] → i dostaje [2] × [Żelazo]” with its remove button. „Dodaj ofertę
 * w budynku…” picks one of the player's buildings, „Dodaj ofertę” adds one at a card's building or at the
 * one building: a building in no group gets a group of its own, named after it. The note says who may
 * trade there, and how many of the map's offers the game registers.
 */
export function createOffersBlock(deps: OffersDeps): OffersBlock {
  const own = deps.words.players.offers;
  const root = element('section', 'editor-players__block');
  // Holds the keyboard where the control it was on is gone and the add control is off.
  root.tabIndex = -1;
  let drawn: readonly unknown[] = [];
  /** The control a new offer hands the keyboard to once the block is drawn with it. */
  let focusNext: string | null = null;

  const { commit } = deps;

  function draw(script: ScriptDocument, { seat: entry, building: only }: OfferScope): void {
    const { seat } = entry;
    const holders = offersOf(script, seat).filter(
      (holder) => only === undefined || holder.group.id === only.group,
    );
    const shown = holders.reduce((sum, holder) => sum + holder.offers.length, 0);

    const buildings =
      only === undefined
        ? script.units.filter(
            (unit): unit is Building => unit.kind === 'building' && unit.seat === seat && deps.trades(unit),
          )
        : [only];
    const trading = only === undefined || deps.trades(only);
    const total = tradeAgreementCount(script);
    const note = createNote();
    /** A new offer at `building`, or why not, said beside the add control. */
    const addAt = (building: Building): void => {
      const made = addOffer(deps.script(), building.id, NEW_OFFER, deps.buildingName(building));
      if (made.refused === null) {
        focusNext = newOfferKey(made.script, building.id);
        commit(seat, made.script);
      } else
        note.say(
          made.refused === 'full'
            ? formatMessage(own.full, { max: OFFER_LIMIT })
            : made.refused === 'listFull'
              ? own.listFull
              : deps.words.shell.noFreeId,
        );
    };
    const full = total >= OFFER_LIMIT;
    // Listing every building of the player, each card adds where it stands; one building adds at the head.
    const cards = holders.map((holder) => {
      const here = holder.buildings.find((building) => building.seat === seat && deps.trades(building));
      const add = only !== undefined || here === undefined || full ? null : () => addAt(here);
      return card(seat, holder.group, holder.buildings, holder.offers, add);
    });
    const addField = element(
      'span',
      only === undefined
        ? 'on-res-field editor-players__select editor-players__adder'
        : 'editor-players__adder',
    );
    if (only === undefined) {
      const choices: DropdownChoice<string>[] = [
        { id: '', label: own.add, disabled: true },
        ...buildings.map((building) => ({
          id: building.id,
          label: deps.buildingName(building),
          detail: formatMessage(own.at, { x: building.hx, y: building.hy }),
        })),
      ];
      const add = dropdownControl<string>({
        label: own.add,
        className: 'on-res-select',
        entries: choices,
        active: '',
        onPick(id) {
          add.setActive('');
          const building = buildings.find((each) => each.id === id);
          if (building !== undefined) addAt(building);
        },
      });
      add.button.setAttribute(KEY_ATTRIBUTE, ADD_OFFER_KEY);
      add.setDisabled(full || buildings.length === 0);
      addField.append(add.root);
    } else {
      const add = button('on-button');
      write(add, own.addHere);
      add.setAttribute(KEY_ATTRIBUTE, ADD_OFFER_KEY);
      add.disabled = full || !trading;
      add.addEventListener('click', () => addAt(only));
      addField.append(add);
    }
    const holder = element('div', 'editor-players__adding');
    holder.append(addField, note.element);
    note.clearsOnLeaving(holder);
    const nodes: HTMLElement[] = [listHead(countedLabel(own.title, shown), holder), ...cards];
    // A disabled control says why beside it.
    if (!trading) nodes.push(noteLine(own.vehicle));
    else if (full) nodes.push(noteLine(formatMessage(own.full, { max: OFFER_LIMIT })));
    else if (buildings.length === 0) nodes.push(noteLine(own.noBuildings));

    const control = seatControl(script, entry);
    const who = TRADING_CONTROLS.has(control)
      ? own.computer
      : formatMessage(own.notComputer, { control: deps.controlName(control) });
    const count =
      total > OFFER_LIMIT
        ? formatMessage(own.over, { count: total, max: OFFER_LIMIT })
        : formatMessage(own.note, { count: total, max: OFFER_LIMIT });
    nodes.push(noteLine(`${who} ${count}`));
    root.replaceChildren(...nodes);
  }

  /** The offers of `group`, which holds `buildings`: its one building's name, or the line that the
   *  whole group has them; then each offer, and „Dodaj ofertę” there where `add` is given. */
  function card(
    seat: Seat,
    group: BuildingsGroup,
    buildings: readonly Building[],
    offers: readonly Offer[],
    add: (() => void) | null,
  ): HTMLElement {
    const box = element('div', 'editor-players__offers');
    const [only] = buildings;
    const title = element('p', 'editor-players__offer-title');
    if (buildings.length === 1 && only !== undefined) {
      write(title, deps.buildingName(only));
      const at = element('small', 'editor-players__count');
      write(at, formatMessage(own.at, { x: only.hx, y: only.hy }));
      title.append(' ', at);
    } else {
      const count = buildings.length;
      write(
        title,
        formatMessage(own.group, {
          group: groupTitle(deps.words, group),
          buildings: formatMessage(pluralForm(count, own.buildings, bcp47Tag()), { count }),
        }),
      );
    }
    box.append(title);
    // Offers belong to the group, so they hold at the buildings other players have in it too.
    const others = buildings.filter((building) => building.seat !== seat).length;
    if (others > 0)
      box.append(noteLine(formatMessage(pluralForm(others, own.othersHold, bcp47Tag()), { count: others })));
    const list = element('ul', 'editor-players__offerlist');
    for (const [index, offer] of offers.entries())
      list.append(offerRow(seat, group, index, offer, title.textContent ?? ''));
    box.append(list);
    if (add !== null) {
      const more = button('on-button editor-players__offer-add', GLYPH.plus);
      more.append(own.addHere);
      more.setAttribute(KEY_ATTRIBUTE, `offers.${group.id}.add`);
      more.addEventListener('click', add);
      box.append(more);
    }
    return box;
  }

  /** One offer, framed as one unit: the merchant gives, an arrow, then gets, each an amount and a good,
   *  and its remove button over the whole frame's height. */
  function offerRow(
    seat: Seat,
    group: BuildingsGroup,
    index: number,
    offer: Offer,
    place: string,
  ): HTMLElement {
    const key = `offers.${group.id}.${index}`;
    const set = (next: Offer): void => commit(seat, setOffer(deps.script(), group.id, index, next));
    const side = (
      label: string,
      amount: 'giveAmount' | 'takeAmount',
      good: 'give' | 'take',
      names: { readonly amount: string; readonly good: string },
    ): HTMLElement => {
      const words = element('span', 'editor-players__offer-word');
      write(words, label);
      const stepper = createStepper(deps.words.players.start, {
        key: `${key}.${amount}`,
        name: names.amount,
        range: AMOUNT,
        value: offer[amount],
        enabled: true,
        said: deps.told(`${key}.${amount}`),
        set(count, said) {
          set({ ...offer, [amount]: count });
          if (said !== '') deps.tell(`${key}.${amount}`, said);
          return null;
        },
      });
      const pick = dropdownControl<string>({
        label: names.good,
        className: 'on-res-select',
        entries: deps.goods.map((choice) => ({
          id: choice.slug,
          label: choice.name,
          goodId: choice.slug,
          ...(choice.detail === undefined ? {} : { detail: choice.detail }),
        })),
        active: offer[good],
        icons: deps.goodIcons,
        onPick: (slug) => set({ ...offer, [good]: slug }),
      });
      pick.button.setAttribute(KEY_ATTRIBUTE, `${key}.${good}`);
      const field = element('span', 'on-res-field editor-players__select');
      field.append(pick.root);
      const controls = element('span', 'editor-players__offer-controls');
      const times = element('span', '');
      write(times, '×');
      controls.append(stepper, times, field);
      const holder = element('span', 'editor-players__offer-side');
      holder.dataset.side = good;
      holder.append(words, controls);
      return holder;
    };
    const item = element('li', 'editor-players__offer');
    const remove = button('editor-players__remove', GLYPH.close);
    remove.setAttribute(KEY_ATTRIBUTE, `${key}.remove`);
    const removeLabel = formatMessage(own.remove, { building: place });
    remove.setAttribute('aria-label', removeLabel);
    setTip(remove, removeLabel);
    remove.addEventListener('click', () => commit(seat, removeOffer(deps.script(), group.id, index)));
    item.append(
      side(own.give, 'giveAmount', 'give', { amount: own.giveAmount, good: own.giveGood }),
      element('span', 'editor-players__offer-arrow', GLYPH.arrow),
      side(own.take, 'takeAmount', 'take', { amount: own.takeAmount, good: own.takeGood }),
      remove,
    );
    return item;
  }

  return {
    element: root,
    show(script, scope) {
      const now = [
        scope.seat,
        scope.building,
        script.groups,
        script.units,
        script.seats,
        script.lobby,
        script.unparsed,
      ];
      if (now.every((held, at) => held === drawn[at])) return;
      drawn = now;
      const key = focusNext ?? focusedKey(root);
      focusNext = null;
      draw(script, scope);
      if (key !== null) focusFirstKey(root, [key, ADD_OFFER_KEY], root);
    },
  };
}
