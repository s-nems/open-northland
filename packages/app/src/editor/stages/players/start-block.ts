import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  copyStart,
  kitOf,
  playerStep,
  removalEffects,
  removeStart,
  START_CHOICES,
  type Start,
  type StartChoice,
  seatControl,
  seatEligibility,
  seatHeadquarters,
  setKit,
  startEdit,
  unitsStart,
} from '@open-northland/editor/players';
import { button, element, setAttribute, setTip, write } from '../../../hud/dom/parts/dom.js';
import { createSegmented, type SegmentedOption } from '../../../hud/dom/parts/segmented.js';
import { joinSentences } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../i18n/index.js';
import { focusedKey, focusFirstKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { nodePlace, showOnMapButton } from '../../shell/map/show-on-map.js';
import { createNote } from '../../shell/note.js';
import { countedLabel, groupTitle, noteLine, type PlayersContext } from './context.js';
import type { StartPlacing } from './placing.js';
import { askFirst, countersLine, startCounts } from './start-asks.js';
import { OBJECTS_KEY, STOCK_ADD_KEY, startHolds } from './start-holds.js';
import { buildingName, contentName, type PlayersView, seatText } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];
type Building = Start['headquarters'];

/** The keys of the start's controls, which an undo of their steps hands the keyboard to. The kits' strip
 *  hands it on to its pressed choice. */
export const START_KEYS = {
  move: 'start.move',
  show: 'start.show',
  kit: 'start.kit',
  objects: OBJECTS_KEY,
  stock: STOCK_ADD_KEY,
  copy: 'start.copy',
} as const;
/** The key of the link to the first rule that counts the player's units without a group. */
const COUNTERS_KEY = 'start.counters.rule';
/** The key of choice `choice` of the kits' strip. */
const choiceKey = (choice: StartChoice): string => `${START_KEYS.kit}.${choice}`;

/** The goods the stores of `buildings` hold. */
const goodsIn = (buildings: readonly Building[]): number =>
  buildings.reduce(
    (sum, building) => sum + (building.stock ?? []).reduce((all, row) => all + row.amount, 0),
    0,
  );

/** The start part of a player's detail: where it starts, its kit, what it holds, and the copy of all of
 *  it to the other players. */
export interface StartBlock {
  readonly element: HTMLElement;
  /** „Skopiuj innym graczom”, which stands last on the tab, after the papers. */
  readonly copy: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/**
 * The start of the selected player: where it starts, at its headquarters with „Przestaw”, else where its
 * units start, each with the button that shows it on the map; then „Zestaw”, one strip of what it starts
 * with: „Brak”, no headquarters, „Sama kwatera” and the kits. The strip shows what the map holds; a kit
 * for a player without a headquarters arms the map to place it, „Brak” takes the headquarters away once
 * the author says so. Then what the start holds and its „Zapasy”; each edit one undo step that the map
 * draws as it lands. A closed player's start stays editable as data, but is placed and moved only once it
 * is open. A monster people's player without a headquarters has no kit: a line says what it starts with.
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

  const ground = (seat: Seat) => placing.ground(seat);
  const isHeadquarters = ctx.choices.isHeadquarters;

  /** The headquarters by the game's name, with its people where they are not the player's. */
  function headquartersName(entry: SeatEntry, headquarters: Building): string {
    const building = buildingName(ctx, headquarters);
    const tribe = ctx.choices.houseTribe(headquarters.house, headquarters.level);
    return tribe === undefined || tribe === entry.tribe
      ? building
      : formatMessage(own.foreign, { building, tribe: contentName(ctx.words, ctx.choices, 'tribe', tribe) });
  }

  /** Where the player starts: its headquarters with „Przestaw”, else where its units start, else why it
   *  has no place. */
  function position(view: PlayersView, entry: SeatEntry, start: Start | undefined): HTMLElement {
    const { seat } = entry;
    const closed = seatControl(view.script, entry) === 'closed';
    const line = element('div', 'editor-players__position');
    const where = element('span', '');
    const tools = element('span', 'editor-players__tools');
    line.append(where, tools);
    const shown = (hx: number, hy: number): void => {
      const show = showOnMapButton(ctx.words.shell, () => ctx.showPlace(nodePlace(hx, hy)));
      show.setAttribute(KEY_ATTRIBUTE, START_KEYS.show);
      tools.append(show);
    };
    if (start !== undefined) {
      const { hx, hy } = start.headquarters;
      write(
        where,
        formatMessage(own.headquartersAt, {
          building: headquartersName(entry, start.headquarters),
          x: hx,
          y: hy,
        }),
      );
      shown(hx, hy);
      const armed = placing.armed() === seat;
      const move = button('on-button');
      move.setAttribute(KEY_ATTRIBUTE, START_KEYS.move);
      write(move, armed ? own.armed : own.move);
      setAttribute(move, 'aria-pressed', String(armed));
      move.disabled = closed;
      setTip(move, closed ? own.closedTip : '');
      move.addEventListener('click', () => {
        if (placing.armed() === seat) ctx.map.cancel();
        else placing.arm(seat);
      });
      tools.append(move);
      return line;
    }
    const first = unitsStart(view.script.units.filter((unit) => unit.seat === seat));
    if (first !== undefined) {
      write(where, formatMessage(own.unitsAt, { x: first.hx, y: first.hy }));
      shown(first.hx, first.hy);
      return line;
    }
    // A seat a person may take that owns no unit is a refusal of the game: the line says the fix.
    write(where, seatEligibility(view.script, entry).claimable && !closed ? own.noUnit : own.nowhere);
    return line;
  }

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const closed = seatControl(view.script, entry) === 'closed';
    const start = view.starts.get(seat);
    const nodes: HTMLElement[] = [position(view, entry, start)];
    // What the start's edits leave where it stands.
    if (start !== undefined && start.outside > 0)
      nodes.push(
        noteLine(formatMessage(pluralForm(start.outside, own.outside, bcp47Tag()), { count: start.outside })),
      );

    // A monster people has no headquarters and no trades, so no kit: what it starts with is its units.
    const monster = ctx.choices.isMonster(entry.tribe);
    if (start === undefined && monster) {
      nodes.push(noteLine(ctx.words.players.monster.start), ...countersLine(ctx, view, seat, COUNTERS_KEY));
      nodes.push(...startHolds(ctx, view, entry));
      root.replaceChildren(...nodes);
      drawCopy(view, entry, start);
      return;
    }

    // „Zestaw”: what the map holds, or the kit the armed map places.
    const matched: StartChoice | null = start === undefined ? 'none' : kitOf(start);
    const placingKit = start === undefined && placing.armed() === seat;
    const lit = placingKit ? placing.kitOf(view, seat) : matched;
    // A player without a headquarters takes one only where it is open and its tribe has one.
    const refused =
      start !== undefined
        ? monster
          ? ctx.words.players.monster.kits
          : ''
        : closed
          ? own.closedTip
          : ctx.choices.houses.headquarters(entry.tribe) === undefined
            ? refusals.noHeadquarters
            : '';
    const kitNote = createNote();
    const kits = createSegmented(START_CHOICES, own.kitLabel, (choice) => {
      const from = kits.element.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${choiceKey(choice)}"]`);
      choose(entry, choice, (said) => kitNote.say(said), from);
    });
    const option = (choice: StartChoice): SegmentedOption => ({
      label: own.kits[choice].name,
      tooltip: choice !== 'none' && refused !== '' ? refused : own.kits[choice].note,
      enabled: choice === 'none' || refused === '',
    });
    kits.update(
      {
        none: option('none'),
        bare: option('bare'),
        modest: option('modest'),
        usual: option('usual'),
        rich: option('rich'),
      },
      lit,
    );
    kits.element.setAttribute(KEY_ATTRIBUTE, START_KEYS.kit);
    kits.element.tabIndex = -1;
    // The strip hands the keyboard it is given to its pressed choice.
    kits.element.addEventListener('focus', () =>
      (
        kits.element.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        kits.element.querySelector<HTMLElement>('button:not([disabled])')
      )?.focus(),
    );
    // The left and right arrows walk the choices, and never move the map.
    kits.element.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      const options = [...kits.element.children].filter((node) => node instanceof HTMLElement);
      const at = options.indexOf(document.activeElement as HTMLElement);
      if (step === 0 || at < 0) return;
      event.preventDefault();
      event.stopPropagation();
      options[(at + step + options.length) % options.length]?.focus();
    });
    // Each option keyed, so the keyboard stays on the one pressed as the block is drawn anew.
    for (const [at, node] of [...kits.element.children].entries())
      node.setAttribute(KEY_ATTRIBUTE, choiceKey(START_CHOICES[at] ?? 'none'));
    nodes.push(countedLabel(own.kit), kits.element, kitNote.element);
    nodes.push(
      noteLine(
        placingKit
          ? own.armed
          : refused !== '' && !closed
            ? refused
            : lit === null
              ? own.kitChanged
              : own.kits[lit].note,
      ),
    );
    nodes.push(...countersLine(ctx, view, seat, COUNTERS_KEY));

    nodes.push(...startHolds(ctx, view, entry));
    root.replaceChildren(...nodes);
    drawCopy(view, entry, start);
  }

  /** `choice` for `entry`'s start, picked on the strip at `from`: `say` tells why the map refused it. */
  function choose(
    entry: SeatEntry,
    choice: StartChoice,
    say: (refusal: string) => void,
    from: HTMLElement | null,
  ): void {
    const { seat } = entry;
    const view = ctx.read();
    const start = view.starts.get(seat);
    const back = (): void => {
      show(ctx.read(), entry, true);
      focusKey(root, choiceKey(choice), from ?? root);
    };
    if (choice === 'none') {
      // „Brak” of a player without a headquarters only ends the placing it waits for.
      if (start === undefined) {
        if (placing.armed() === seat) ctx.map.cancel();
        return;
      }
      askNone(view, seat, back);
      return;
    }
    placing.chose(seat, choice);
    // A player without a headquarters takes one where the author clicks the map.
    if (start === undefined) {
      placing.arm(seat);
      return;
    }
    const giveKit = (): void => {
      const change = setKit(ctx.read().script, seat, choice, ground(seat), isHeadquarters);
      const refused =
        change === null ? refusals.noHeadquarters : placing.commit(ctx.read(), change, ['kit', { seat }]);
      if (refused !== null) say(refused);
    };
    // A start the author built or changed is replaced only once they say so.
    const counts = startCounts(ctx, start);
    if (counts.other === 0 && kitOf(start) !== null) {
      giveKit();
      return;
    }
    const text =
      choice === 'bare'
        ? counts.other === 0
          ? own.bareAskTextPeople
          : own.bareAskText
        : counts.other === 0
          ? own.kitAskTextPeople
          : own.kitAskText;
    askFirst(ctx, scale(), {
      title: own.kitAskTitle,
      subtitle: seatText(ctx.words.players, view, seat, true),
      lines: [
        noteLine(formatMessage(text, { ...counts, kit: own.kits[choice].name })),
        // „Sama kwatera” says its store empties in its own words.
        ...(choice === 'bare' ? [] : stockLine(start.headquarters.stock)),
        ...countersLine(ctx, view, seat, null),
      ],
      confirm: own.kitAskReplace,
      run: giveKit,
      back,
    });
  }

  /** „Brak” of a seat with a start: every headquarters of the seat goes with its stock once the author
   *  says so, and the seat's other units stay. */
  function askNone(view: PlayersView, seat: Seat, back: () => void): void {
    const tag = bcp47Tag();
    const headquarters = seatHeadquarters(view.script.units, seat, isHeadquarters);
    const goods = goodsIn(headquarters);
    const gone = formatMessage(pluralForm(headquarters.length, own.noneAskText, tag), {
      count: headquarters.length,
    });
    const stock =
      goods === 0 ? '' : formatMessage(pluralForm(goods, own.noneAskStock, tag), { count: goods });
    const { emptied } = removalEffects(view.script, new Set(headquarters.map((unit) => unit.id)));
    askFirst(ctx, scale(), {
      title: own.noneAskTitle,
      subtitle: seatText(ctx.words.players, view, seat, true),
      lines: [
        noteLine(joinSentences(ctx.words.shell, [gone, stock])),
        noteLine(own.noneAskStays),
        ...emptied.map((group) =>
          noteLine(formatMessage(own.askGroup, { group: groupTitle(ctx.words, group) })),
        ),
        ...countersLine(ctx, view, seat, null),
      ],
      confirm: own.noneAskRemove,
      run() {
        const now = ctx.read();
        const next = removeStart(now.script, seat, isHeadquarters);
        ctx.commit(startEdit(playerStep('removeStart', { seat }), now.script, next));
      },
      back,
    });
  }

  /** „Skopiuj start innym graczom”, which copies a start with a headquarters. */
  function drawCopy(view: PlayersView, entry: SeatEntry, start: Start | undefined): void {
    const { seat } = entry;
    const others = view.script.seats.length - 1;
    const copy = button('on-button');
    copy.setAttribute(KEY_ATTRIBUTE, START_KEYS.copy);
    write(copy, own.copy);
    copy.disabled = others < 1 || start === undefined;
    setTip(copy, start === undefined ? own.copyNeedsHeadquarters : '');
    const copyNote = createNote();
    copy.addEventListener('click', () => {
      const now = ctx.read();
      const targets = now.script.seats.flatMap((other) => {
        const held = other.seat === seat ? undefined : now.starts.get(other.seat);
        return held === undefined ? [] : [{ seat: other.seat, start: held }];
      });
      if (targets.length === 0) {
        copyStartNow();
        return;
      }
      askFirst(ctx, scale(), {
        title: own.copyAskTitle,
        subtitle: seatText(ctx.words.players, now, seat, true),
        lines: [
          noteLine(own.copyAskText),
          ...targets.map((target) => {
            const counts = startCounts(ctx, target.start);
            return noteLine(
              formatMessage(counts.other === 0 ? own.copyAskSeatPeople : own.copyAskSeat, {
                player: seatText(ctx.words.players, now, target.seat),
                ...counts,
              }),
            );
          }),
        ],
        confirm: own.copyAskReplace,
        run: copyStartNow,
        back: () => focusKey(copyRoot, START_KEYS.copy, copyRoot),
      });
    });
    function copyStartNow(): void {
      const now = ctx.read();
      const change = copyStart(now.script, seat, ctx.choices.houses, ground, isHeadquarters);
      if ('refused' in change) {
        copyNote.say(change.refused === 'noFreeId' ? ctx.words.shell.noFreeId : refusals.noRoom);
        return;
      }
      ctx.commit(startEdit(playerStep('copyStart', { seat }), now.script, change.script));
      ctx.map.units.hold(change.placed);
      const tag = bcp47Tag();
      const given = others - change.unplaced.length;
      const parts = [formatMessage(own.copied, { player: seatText(ctx.words.players, now, seat) })];
      if (given > 0) parts.push(formatMessage(pluralForm(given, own.copiedGiven, tag), { count: given }));
      const unplaced = change.unplaced.length;
      if (unplaced > 0)
        parts.push(formatMessage(pluralForm(unplaced, own.copiedUnplaced, tag), { count: unplaced }));
      if (change.skipped > 0) parts.push(formatMessage(own.copiedSkipped, { count: change.skipped }));
      ctx.toast(joinSentences(ctx.words.shell, parts));
    }
    copyRoot.replaceChildren(countedLabel(own.copyTitle), noteLine(own.copyNote), copy, copyNote.element);
  }

  /** The line that the headquarters' stock gives way to the kit's, with its count; none when empty. */
  function stockLine(stock: readonly { readonly amount: number }[] | undefined): HTMLElement[] {
    const goods = stock?.reduce((sum, row) => sum + row.amount, 0) ?? 0;
    return goods === 0
      ? []
      : [noteLine(formatMessage(pluralForm(goods, own.stockReplaced, bcp47Tag()), { count: goods }))];
  }

  function show(view: PlayersView, entry: SeatEntry, force = false): void {
    const now = [entry, view.starts, view.script.seats, placing.armed()];
    if (!force && now.every((held, at) => held === drawn[at])) return;
    drawn = now;
    const key = focusedKey(root) ?? focusedKey(copyRoot);
    draw(view, entry);
    if (key === null) return;
    const list = key.split('.').slice(0, 2).join('.');
    const home = key.startsWith('start.copy') ? copyRoot : root;
    // A control the redraw dropped hands the keyboard to its list's „Dodaj …”, or to the kits' strip.
    focusFirstKey(home, [key, `${list}.add`, START_KEYS.kit], root);
  }

  return {
    element: root,
    copy: copyRoot,
    show: (view, entry) => show(view, entry),
  };
}
