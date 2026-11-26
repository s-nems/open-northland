import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  addBuilding,
  copyStart,
  KIT_IDS,
  type KitId,
  kitOf,
  playerStep,
  type StartChange,
  scriptEdit,
  seatControl,
  seatUnits,
  setKit,
  setPeople,
  setStock,
  stockHolder,
  withoutUnits,
} from '@open-northland/editor/players';
import { goodIconMarkup } from '../../../../hud/dom/good-art.js';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { createNote } from '../../shell/note.js';
import { noteLine, type PlayersContext } from './context.js';
import type { StartPlacing } from './placing.js';
import { startGround } from './start-ground.js';
import { createStepper, type StepperRange } from './stepper.js';
import { contentName, type PlayersView, seatText } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];
type Unit = ScriptDocument['units'][number];

/** The keys of the start's controls, which an undo of their steps hands the keyboard to. */
export const START_KEYS = {
  place: 'start.place',
  kit: 'start.kit',
  people: 'start.people.add',
  buildings: 'start.buildings.add',
  stock: 'start.stock.add',
  copy: 'start.copy',
} as const;
/** People of a trade and goods of the stock a start holds (UI.md „Ludzie”, „Zapasy”). Editor design
 *  values. */
const PEOPLE: StepperRange = { max: 99, step: 1 };
const STOCK: StepperRange = { max: 999, step: 5 };
/** The width of the dialog that asks before the headquarters goes, in design px. */
const ASK_WIDTH = 460;
/** A good's icon before its name in „Zapasy”, in design px. An editor design value. */
const GOOD_ICON_PX = 22;

/** The start part of a player's detail: where it starts, its kit, people, buildings and stock, and the
 *  copy of all of it to the other players. */
export interface StartBlock {
  readonly element: HTMLElement;
  /** „Skopiuj start innym graczom”, which stands after the papers and the bans. */
  readonly copy: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/**
 * The start of the selected player (UI.md "Start detail"): its position with „Postaw start” or „Przestaw
 * na mapie”, „Zestaw”, „Ludzie”, „Budynki” and „Zapasy”, each edit one undo step that the map draws as it
 * lands. A closed player's start stays editable as data, but is placed and moved only once it is open.
 */
export function createStartBlock(
  ctx: PlayersContext,
  placing: StartPlacing,
  scale: () => number,
): StartBlock {
  const own = ctx.words.players.start;
  const root = element('section', 'editor-players__start');
  const copyRoot = element('section', 'editor-players__block');
  let drawn: readonly unknown[] = [];
  const refusals = ctx.words.players.placing;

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
    const view = ctx.read();
    const refused = placing.commit(view, change, [step, { seat }]);
    if (refused === null && said !== '') ctx.tell(at, said);
    return refused;
  };
  const edit = (next: ScriptDocument, step: Parameters<typeof playerStep>[0], seat: Seat): void => {
    const view = ctx.read();
    ctx.commit(scriptEdit(playerStep(step, { seat }), view.script, next));
  };

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const closed = seatControl(view.script, entry) === 'closed';
    const held = view.holdings.get(seat);
    const nodes: HTMLElement[] = [];

    // Where the player starts.
    const position = element('div', 'editor-players__position');
    const where = element('span', '');
    write(
      where,
      held === undefined ? own.nowhere : formatMessage(own.position, { x: held.start.hx, y: held.start.hy }),
    );
    const armed = placing.armed() === seat;
    const place = button(held === undefined ? 'on-button on-button--primary' : 'on-button');
    place.setAttribute(KEY_ATTRIBUTE, START_KEYS.place);
    write(place, armed ? own.armed : held === undefined ? own.place : own.move);
    setAttribute(place, 'aria-pressed', String(armed));
    place.disabled = closed;
    setTip(place, closed ? own.closedTip : '');
    place.addEventListener('click', () => {
      if (placing.armed() === seat) ctx.map.cancel();
      else placing.arm(seat);
    });
    position.append(where, place);
    nodes.push(position);

    // „Zestaw”.
    const matched = kitOf(view.script, seat, isHeadquarters);
    const lit: KitId | null = held === undefined ? placing.kitOf(view, seat) : matched;
    const kitNote = createNote();
    const kits = createSegmented(KIT_IDS, own.kitLabel, (kit) => {
      placing.chose(seat, kit);
      if (held === undefined) {
        show(ctx.read(), entry, true);
        return;
      }
      const change = setKit(ctx.read().script, seat, kit, ctx.choices.houses, ground(seat), isHeadquarters);
      const refused = change === null ? refusals.noHeadquarters : take(change, 'kit', seat, START_KEYS.kit);
      if (refused !== null) kitNote.say(refused);
    });
    const kitOption = (kit: KitId) => ({ label: own.kits[kit].name, tooltip: own.kits[kit].note });
    kits.update({ modest: kitOption('modest'), usual: kitOption('usual'), rich: kitOption('rich') }, lit);
    kits.element.setAttribute(KEY_ATTRIBUTE, START_KEYS.kit);
    kits.element.tabIndex = -1;
    nodes.push(label(own.kit), kits.element, kitNote.element);
    nodes.push(
      noteLine(
        held === undefined
          ? own.kitFirst
          : matched === null
            ? own.kitChanged
            : `${own.kits[matched].note} ${own.kitSize}`,
      ),
    );

    const units = seatUnits(view.script, seat);
    const blocked = held === undefined;
    if (blocked) nodes.push(noteLine(own.needsStart));

    // „Ludzie”.
    const people = units.filter((unit): unit is Extract<Unit, { kind: 'person' }> => unit.kind === 'person');
    const byJob = new Map<string, number>();
    for (const person of people) byJob.set(person.job, (byJob.get(person.job) ?? 0) + 1);
    nodes.push(label(own.people, people.length));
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
        START_KEYS.people,
        own.addPerson,
        ctx.choices.people.filter((job) => !byJob.has(job.slug)),
        blocked,
        (job) =>
          take(
            setPeople(ctx.read().script, seat, job, 1, ground(seat), isHeadquarters),
            'people',
            seat,
            START_KEYS.people,
          ),
      ),
    );

    // „Budynki”.
    const buildings = units.filter(
      (unit): unit is Extract<Unit, { kind: 'building' }> => unit.kind === 'building',
    );
    nodes.push(label(own.buildings, buildings.length));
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
      adder(START_KEYS.buildings, own.addBuilding, ctx.choices.buildingsOf(entry.tribe), blocked, (slug) => {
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
        return take(change, 'buildings', seat, START_KEYS.buildings);
      }),
    );

    // „Zapasy”.
    const holder = stockHolder(view.script, seat, isHeadquarters);
    const stock = holder?.stock ?? [];
    nodes.push(
      label(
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
        START_KEYS.stock,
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
    root.replaceChildren(...nodes);

    // „Skopiuj start innym graczom”.
    const others = view.script.seats.length - 1;
    const copy = button('on-button editor-players__copy');
    copy.setAttribute(KEY_ATTRIBUTE, START_KEYS.copy);
    write(copy, own.copy);
    copy.disabled = others < 1;
    const copyNote = createNote();
    copy.addEventListener('click', () => {
      const now = ctx.read();
      const change = copyStart(now.script, seat, ctx.choices.houses, ground, isHeadquarters);
      if ('refused' in change) {
        copyNote.say(change.refused === 'noFreeId' ? ctx.words.shell.noFreeId : refusals.noRoom);
        return;
      }
      ctx.commit(scriptEdit(playerStep('copyStart', { seat }), now.script, change.script));
      ctx.map.units.hold(change.placed);
      const player = seatText(ctx.words.players, now, seat);
      const parts = [formatMessage(own.copied, { player, count: others })];
      if (change.unplaced.length > 0)
        parts.push(formatMessage(own.copiedUnplaced, { count: change.unplaced.length }));
      if (change.skipped > 0) parts.push(formatMessage(own.copiedSkipped, { count: change.skipped }));
      ctx.toast(parts.join(' '));
    });
    copyRoot.replaceChildren(copy, copyNote.element, noteLine(own.copyNote));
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
        else focusKey(root, START_KEYS.buildings, root);
      },
      actions: {
        cancel: own.askKeep,
        primary: { label: own.askRemove, run: gone },
        startOn: 'cancel',
      },
    });
    dialog.body.append(noteLine(own.askText));
  }

  function show(view: PlayersView, entry: SeatEntry, force = false): void {
    const now = [entry, view.script.units, view.script.seats, placing.armed()];
    if (!force && now.every((held, at) => held === drawn[at])) return;
    drawn = now;
    const key = focusedKey(root) ?? focusedKey(copyRoot);
    draw(view, entry);
    if (key === null) return;
    const list = key.split('.').slice(0, 2).join('.');
    const fallback =
      root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${list}.add"]`) ??
      root.querySelector<HTMLElement>('button') ??
      root;
    focusKey(key.startsWith('start.copy') ? copyRoot : root, key, fallback);
  }

  return {
    element: root,
    copy: copyRoot,
    show: (view, entry) => show(view, entry),
  };

  function label(text: string, count?: number): HTMLElement {
    const title = element('h4', 'editor-players__label');
    write(title, text);
    if (count !== undefined) {
      const counted = element('span', 'editor-players__count');
      write(counted, String(count));
      title.append(' ', counted);
    }
    return title;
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
}
