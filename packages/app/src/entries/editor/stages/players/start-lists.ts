import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  addBuilding,
  playerStep,
  type StartChange,
  scriptEdit,
  seatUnits,
  setPeople,
  setStock,
  stockHolder,
  withoutUnits,
} from '@open-northland/editor/players';
import { goodIconMarkup } from '../../../../hud/dom/good-art.js';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { createNote } from '../../shell/note.js';
import { countedLabel, noteLine, type PlayersContext } from './context.js';
import type { StartPlacing } from './placing.js';
import { startGround } from './start-ground.js';
import { createStepper, type StepperRange } from './stepper.js';
import { contentName, type PlayersView, seatText } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];
type Unit = ScriptDocument['units'][number];

/** The keys of the lists' „Dodaj …” selects, which an undo of their steps hands the keyboard to. */
export const LIST_KEYS = {
  people: 'start.people.add',
  buildings: 'start.buildings.add',
  stock: 'start.stock.add',
} as const;
/** People of a trade and goods of the stock a start holds (UI.md „Ludzie”, „Zapasy”). Editor design
 *  values. */
const PEOPLE: StepperRange = { max: 99, step: 1 };
const STOCK: StepperRange = { max: 999, step: 5 };
/** The width of the dialog that asks before the headquarters goes, in design px. */
const ASK_WIDTH = 460;
/** A good's icon before its name in „Zapasy”, in design px. An editor design value. */
const GOOD_ICON_PX = 22;

/** What a start holds, list by list. */
export interface StartLists {
  /** „Ludzie”, „Budynki” and „Zapasy” of `entry`'s start. */
  draw(view: PlayersView, entry: SeatEntry): HTMLElement[];
}

/**
 * „Ludzie”, „Budynki” and „Zapasy” of a start (UI.md "Start detail"): a row per trade or good with its
 * stepper, a row per building with its remove button, and a select of what each list has not. People
 * and buildings stand on the map, so they wait for the start; the stock lies in the start's building.
 * `home` takes the keyboard when the control it was on leaves.
 */
export function createStartLists(
  ctx: PlayersContext,
  placing: StartPlacing,
  scale: () => number,
  home: () => HTMLElement,
): StartLists {
  const own = ctx.words.players.start;
  const ground = (seat: Seat) => startGround(ctx.map.world(), ctx.choices.footprint, seat);
  const isHeadquarters = ctx.choices.isHeadquarters;
  /** Put `change` in place as `step` of `seat`, saying `said` beside control `at` once it is taken. */
  const take = (
    change: StartChange,
    step: Parameters<typeof playerStep>[0],
    seat: Seat,
    at: string,
    said = '',
  ) => {
    const refused = placing.commit(ctx.read(), change, [step, { seat }]);
    if (refused === null && said !== '') ctx.tell(at, said);
    return refused;
  };
  const edit = (next: ScriptDocument, step: Parameters<typeof playerStep>[0], seat: Seat): void => {
    ctx.commit(scriptEdit(playerStep(step, { seat }), ctx.read().script, next));
  };

  function draw(view: PlayersView, entry: SeatEntry): HTMLElement[] {
    const { seat } = entry;
    const held = view.holdings.get(seat);
    const nodes: HTMLElement[] = [];
    const units = seatUnits(view.script, seat);
    const blocked = held === undefined;
    if (blocked) nodes.push(noteLine(own.needsStart));

    // „Ludzie”.
    const people = units.filter((unit): unit is Extract<Unit, { kind: 'person' }> => unit.kind === 'person');
    const byJob = new Map<string, number>();
    for (const person of people) byJob.set(person.job, (byJob.get(person.job) ?? 0) + 1);
    nodes.push(countedLabel(own.people, people.length));
    const peopleList = element('ul', 'editor-players__items');
    for (const [job, count] of byJob) {
      const name = contentName(ctx.words, ctx.choices, 'job', job);
      const key = `start.people.${job}`;
      peopleList.append(
        row(
          name,
          createStepper(own, {
            key,
            name,
            range: PEOPLE,
            value: count,
            enabled: !blocked,
            said: ctx.told(key),
            set: (next, said) =>
              take(
                setPeople(ctx.read().script, seat, job, next, ground(seat), isHeadquarters),
                'people',
                seat,
                key,
                said,
              ),
          }),
        ),
      );
    }
    if (byJob.size > 0) nodes.push(peopleList);
    nodes.push(
      adder(
        LIST_KEYS.people,
        own.addPerson,
        ctx.choices.people.filter((job) => !byJob.has(job.slug)),
        blocked,
        (job) =>
          take(
            setPeople(ctx.read().script, seat, job, 1, ground(seat), isHeadquarters),
            'people',
            seat,
            LIST_KEYS.people,
          ),
      ),
    );

    // „Budynki”.
    const buildings = units.filter(
      (unit): unit is Extract<Unit, { kind: 'building' }> => unit.kind === 'building',
    );
    nodes.push(countedLabel(own.buildings, buildings.length));
    const buildingList = element('ul', 'editor-players__items');
    for (const [at, building] of buildings.entries()) {
      const type = ctx.choices.houseType(building.house, building.level);
      const name =
        type === undefined ? building.house : contentName(ctx.words, ctx.choices, 'houseType', type.building);
      const middle = building === held?.start;
      const text = element('span', 'editor-players__paper');
      write(text, name);
      if (middle) {
        const fixed = element('small', 'editor-players__converted');
        write(fixed, own.middle);
        text.append(fixed);
      }
      const remove = button('editor-players__remove', GLYPH.close);
      remove.setAttribute(KEY_ATTRIBUTE, `start.buildings.${at}.remove`);
      const removeLabel = formatMessage(own.removeBuilding, { building: name });
      remove.setAttribute('aria-label', removeLabel);
      setTip(remove, removeLabel);
      remove.addEventListener('click', () => {
        const gone = () => edit(withoutUnits(ctx.read().script, new Set([building.id])), 'buildings', seat);
        if (!middle || !isHeadquarters(building.house, building.level)) gone();
        else askHeadquarters(view, seat, gone, remove);
      });
      const item = element('li', 'editor-players__item');
      item.append(text, remove);
      buildingList.append(item);
    }
    if (buildings.length > 0) nodes.push(buildingList);
    nodes.push(
      adder(LIST_KEYS.buildings, own.addBuilding, ctx.choices.buildingsOf(entry.tribe), blocked, (slug) => {
        const record = ctx.choices.houseOfType(slug, entry.tribe);
        if (record === undefined) return own.noRecord;
        const change = addBuilding(
          ctx.read().script,
          seat,
          record.house,
          record.level,
          ground(seat),
          isHeadquarters,
        );
        return take(change, 'buildings', seat, LIST_KEYS.buildings);
      }),
    );

    // „Zapasy”.
    const holder = stockHolder(view.script, seat, isHeadquarters);
    const stock = holder?.stock ?? [];
    nodes.push(
      countedLabel(
        own.stock,
        stock.reduce((sum, row) => sum + row.count, 0),
      ),
    );
    if (holder !== null && holder !== held?.start) nodes.push(noteLine(own.stockElsewhere));
    const stockList = element('ul', 'editor-players__items');
    for (const { good, count } of stock) {
      const name = contentName(ctx.words, ctx.choices, 'good', good);
      const key = `start.stock.${good}`;
      stockList.append(
        row(
          name,
          createStepper(own, {
            key,
            name,
            range: STOCK,
            value: count,
            enabled: holder !== null,
            said: ctx.told(key),
            set(next, said) {
              const at = stockHolder(ctx.read().script, seat, isHeadquarters);
              if (at === null) return own.noStockHolder;
              edit(setStock(ctx.read().script, at.id, good, next), 'stock', seat);
              if (said !== '') ctx.tell(key, said);
              return null;
            },
          }),
          good,
        ),
      );
    }
    if (stock.length > 0) nodes.push(stockList);
    const goods = ctx.choices.goods.filter((good) => !stock.some((row) => row.good === good.slug));
    nodes.push(
      adder(
        LIST_KEYS.stock,
        own.addGood,
        goods,
        holder === null,
        (good) => {
          const at = stockHolder(ctx.read().script, seat, isHeadquarters);
          if (at === null) return own.noStockHolder;
          edit(setStock(ctx.read().script, at.id, good, STOCK.step), 'stock', seat);
          return null;
        },
        true,
      ),
    );
    if (holder === null) nodes.push(noteLine(own.noStockHolder));
    return nodes;
  }

  function askHeadquarters(view: PlayersView, seat: Seat, gone: () => void, from: HTMLElement): void {
    const dialog = openEditorDialog({
      title: own.askTitle,
      subtitle: seatText(ctx.words.players, view, seat, true),
      width: ASK_WIDTH,
      scale: scale(),
      closeLabel: messages().hud.shell.close,
      closed: () => {
        if (from.isConnected) from.focus();
        else focusKey(home(), LIST_KEYS.buildings, home());
      },
      actions: {
        cancel: own.askKeep,
        primary: { label: own.askRemove, run: gone },
        startOn: 'cancel',
      },
    });
    dialog.body.append(noteLine(own.askText));
  }

  /** A list's row: the thing's name, a good's after its icon, and its control. */
  function row(name: string, control: HTMLElement, good?: string): HTMLElement {
    const item = element('li', 'editor-players__item');
    const text = element('span', 'editor-players__paper');
    if (good !== undefined) {
      text.innerHTML = goodIconMarkup(GOOD_ICON_PX);
      const frame = text.querySelector<HTMLElement>('.on-good__frame');
      if (frame !== null) ctx.goodIcons(frame, good, GOOD_ICON_PX);
    }
    text.append(name);
    item.append(text, control);
    return item;
  }

  /** „Dodaj …”: a select of what the list has not, which adds the picked one; its refusal said beside it. */
  function adder(
    key: string,
    placeholder: string,
    choices: readonly { readonly slug: string; readonly name: string; readonly detail?: string }[],
    disabled: boolean,
    add: (slug: string) => string | null,
    goods = false,
  ): HTMLElement {
    const note = createNote();
    const entries: DropdownChoice<string>[] = [
      { id: '', label: placeholder, disabled: true },
      ...choices.map((choice) => ({
        id: choice.slug,
        label: choice.name,
        ...(choice.detail === undefined ? {} : { detail: choice.detail }),
        ...(goods ? { goodId: choice.slug } : {}),
      })),
    ];
    const pick = dropdownControl<string>({
      label: placeholder,
      className: 'on-res-select',
      entries,
      active: '',
      ...(goods ? { icons: ctx.goodIcons } : {}),
      onPick(slug) {
        if (slug === '') return;
        const refused = add(slug);
        if (refused !== null) note.say(refused);
        pick.setActive('');
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, key);
    pick.setDisabled(disabled || choices.length === 0);
    const field = element('span', 'on-res-field editor-players__select editor-players__adder');
    field.append(pick.root);
    const holder = element('div', '');
    holder.append(field, note.element);
    note.clearsOnLeaving(holder);
    return holder;
  }

  return { draw };
}
