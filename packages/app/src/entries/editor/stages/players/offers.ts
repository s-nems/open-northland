import { type ScriptDocument, type Seat, tradeAgreementCount } from '@open-northland/data/map-format';
import {
  addOffer,
  type BuildingsGroup,
  NEW_OFFER,
  OFFER_AMOUNTS,
  OFFER_LIMIT,
  type Offer,
  offersOf,
  playerStep,
  removeOffer,
  type SeatControl,
  scriptEdit,
  seatControl,
  setOffer,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { createStepper, type StepperRange } from '../../controls/stepper.js';
import { focusedKey, focusFirstKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { shownMapText } from '../../shell/map-text.js';
import { createNote } from '../../shell/note.js';
import { countedLabel, noteLine, type PlayersContext } from './context.js';
import { controlName } from './seat-row.js';
import { buildingName, type PlayersView } from './view.js';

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

/** The block „Oferty handlowe” of a player's start detail. */
export interface OffersBlock {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/**
 * „Oferty handlowe” (UI.md "Start detail"): the offers a merchant finds at the player's buildings, a card
 * per group of buildings that holds them, each offer its two lines „kupiec oddaje [10] × [Drewno]” and „i
 * dostaje [2] × [Żelazo]” with a remove button. „Dodaj ofertę w budynku…” picks one of the player's
 * buildings: a building in no group gets a group of its own, named after it. The note says who may
 * trade there, and how many of the map's offers the game registers.
 */
export function createOffersBlock(ctx: PlayersContext): OffersBlock {
  const own = ctx.words.players.offers;
  const root = element('section', 'editor-players__block');
  // Holds the keyboard where the control it was on is gone and the add control is off.
  root.tabIndex = -1;
  let drawn: readonly unknown[] = [];
  /** The control a new offer hands the keyboard to once the block is drawn with it. */
  let focusNext: string | null = null;

  const commit = (seat: Seat, next: ScriptDocument): void => {
    ctx.commit(scriptEdit(playerStep('offer', { seat }), ctx.model.main.script, next));
  };

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const holders = offersOf(view.script, seat);
    const shown = holders.reduce((sum, holder) => sum + holder.offers.length, 0);
    const nodes: HTMLElement[] = [countedLabel(own.title, shown)];
    for (const holder of holders) nodes.push(card(seat, holder.group, holder.buildings, holder.offers));

    const buildings = view.script.units.filter(
      (unit): unit is Building => unit.kind === 'building' && unit.seat === seat,
    );
    const total = tradeAgreementCount(view.script);
    const note = createNote();
    const choices: DropdownChoice<string>[] = [
      { id: '', label: own.add, disabled: true },
      ...buildings.map((building) => ({
        id: building.id,
        label: buildingName(ctx, building),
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
        if (building === undefined) return;
        const made = addOffer(ctx.model.main.script, building.id, NEW_OFFER, buildingName(ctx, building));
        if (made.refused === null) {
          focusNext = newOfferKey(made.script, building.id);
          commit(seat, made.script);
        } else
          note.say(
            made.refused === 'full'
              ? formatMessage(own.full, { max: OFFER_LIMIT })
              : made.refused === 'listFull'
                ? own.listFull
                : ctx.words.shell.noFreeId,
          );
      },
    });
    add.button.setAttribute(KEY_ATTRIBUTE, ADD_OFFER_KEY);
    const full = total >= OFFER_LIMIT;
    add.setDisabled(full || buildings.length === 0);
    const addField = element('span', 'on-res-field editor-players__select editor-players__adder');
    addField.append(add.root);
    const holder = element('div', '');
    holder.append(addField, note.element);
    note.clearsOnLeaving(holder);
    nodes.push(holder);
    // A disabled control says why beside it.
    if (full) nodes.push(noteLine(formatMessage(own.full, { max: OFFER_LIMIT })));
    else if (buildings.length === 0) nodes.push(noteLine(own.noBuildings));

    const control = seatControl(view.script, entry);
    const who = TRADING_CONTROLS.has(control)
      ? own.computer
      : formatMessage(own.notComputer, { control: controlName(ctx, control) });
    const count =
      total > OFFER_LIMIT
        ? formatMessage(own.over, { count: total, max: OFFER_LIMIT })
        : formatMessage(own.note, { count: total, max: OFFER_LIMIT });
    nodes.push(noteLine(`${who} ${count}`));
    root.replaceChildren(...nodes);
  }

  /** The offers of `group`, which holds `buildings`: its one building's name, or the line that the
   *  whole group has them; then each offer. */
  function card(
    seat: Seat,
    group: BuildingsGroup,
    buildings: readonly Building[],
    offers: readonly Offer[],
  ): HTMLElement {
    const box = element('div', 'editor-players__offers');
    const [only] = buildings;
    const title = element('p', 'editor-players__offer-title');
    if (buildings.length === 1 && only !== undefined) {
      write(title, buildingName(ctx, only));
      const at = element('small', 'editor-players__count');
      write(at, formatMessage(own.at, { x: only.hx, y: only.hy }));
      title.append(' ', at);
    } else {
      const name =
        group.label === undefined
          ? formatMessage(ctx.words.players.start.groupNumber, { number: group.number })
          : shownMapText(group.label);
      const count = buildings.length;
      write(
        title,
        formatMessage(own.group, {
          group: name,
          buildings: formatMessage(pluralForm(count, own.buildings, bcp47Tag()), { count }),
        }),
      );
    }
    box.append(title);
    const list = element('ul', 'editor-players__items');
    for (const [index, offer] of offers.entries())
      list.append(offerRow(seat, group, index, offer, title.textContent ?? ''));
    box.append(list);
    return box;
  }

  /** One offer: the merchant gives, then gets, each an amount and a good, and its remove button. */
  function offerRow(
    seat: Seat,
    group: BuildingsGroup,
    index: number,
    offer: Offer,
    place: string,
  ): HTMLElement {
    const key = `offers.${group.id}.${index}`;
    const set = (next: Offer): void => commit(seat, setOffer(ctx.model.main.script, group.id, index, next));
    const side = (
      label: string,
      amount: 'giveAmount' | 'takeAmount',
      good: 'give' | 'take',
      names: { readonly amount: string; readonly good: string },
    ): HTMLElement[] => {
      const words = element('span', 'editor-players__offer-side');
      write(words, label);
      const stepper = createStepper(ctx.words.players.start, {
        key: `${key}.${amount}`,
        name: names.amount,
        range: AMOUNT,
        value: offer[amount],
        enabled: true,
        said: ctx.told(`${key}.${amount}`),
        set(count, said) {
          set({ ...offer, [amount]: count });
          if (said !== '') ctx.tell(`${key}.${amount}`, said);
          return null;
        },
      });
      const pick = dropdownControl<string>({
        label: names.good,
        className: 'on-res-select',
        entries: ctx.choices.goods.map((choice) => ({
          id: choice.slug,
          label: choice.name,
          goodId: choice.slug,
          ...(choice.detail === undefined ? {} : { detail: choice.detail }),
        })),
        active: offer[good],
        icons: ctx.goodIcons,
        onPick: (slug) => set({ ...offer, [good]: slug }),
      });
      pick.button.setAttribute(KEY_ATTRIBUTE, `${key}.${good}`);
      const field = element('span', 'on-res-field editor-players__select');
      field.append(pick.root);
      const controls = element('span', 'editor-players__offer-controls');
      const times = element('span', '');
      write(times, '×');
      controls.append(stepper, times, field);
      return [words, controls];
    };
    const item = element('li', 'editor-players__offer');
    const remove = button('editor-players__remove', GLYPH.close);
    remove.setAttribute(KEY_ATTRIBUTE, `${key}.remove`);
    const removeLabel = formatMessage(own.remove, { building: place });
    remove.setAttribute('aria-label', removeLabel);
    setTip(remove, removeLabel);
    remove.addEventListener('click', () => commit(seat, removeOffer(ctx.model.main.script, group.id, index)));
    item.append(
      ...side(own.give, 'giveAmount', 'give', { amount: own.giveAmount, good: own.giveGood }),
      remove,
      ...side(own.take, 'takeAmount', 'take', { amount: own.takeAmount, good: own.takeGood }),
    );
    return item;
  }

  return {
    element: root,
    show(view, entry) {
      const { script } = view;
      const now = [entry, script.groups, script.units, script.seats, script.lobby, script.unparsed];
      if (now.every((held, at) => held === drawn[at])) return;
      drawn = now;
      const key = focusNext ?? focusedKey(root);
      focusNext = null;
      draw(view, entry);
      if (key !== null) focusFirstKey(root, [key, ADD_OFFER_KEY], root);
    },
  };
}
