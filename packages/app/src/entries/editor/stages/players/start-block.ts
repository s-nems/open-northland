import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  copyStart,
  KIT_IDS,
  type KitId,
  kitOf,
  playerStep,
  seatControl,
  seatEligibility,
  setKit,
  startEdit,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { focusedKey, focusFirstKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { createNote } from '../../shell/note.js';
import { countedLabel, noteLine, type PlayersContext } from './context.js';
import type { StartPlacing } from './placing.js';
import { askFirst, countersLine, startCounts } from './start-asks.js';
import { createStartLists, LIST_KEYS, PLACE_KEY } from './start-lists.js';
import { type PlayersView, seatText } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The keys of the start's controls, which an undo of their steps hands the keyboard to. */
export const START_KEYS = {
  place: PLACE_KEY,
  show: 'start.show',
  kit: 'start.kit',
  ...LIST_KEYS,
  copy: 'start.copy',
} as const;
/** The key of the link to the first rule that counts the player's units without a group. */
const COUNTERS_KEY = 'start.counters.rule';

/** The start part of a player's detail: where it starts, its kit, people, buildings and stock, and the
 *  copy of all of it to the other players. */
export interface StartBlock {
  readonly element: HTMLElement;
  /** „Skopiuj innym graczom”, which stands last on the tab, after the papers. */
  readonly copy: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/**
 * The start of the selected player: its position with the button that shows it on the map and „Postaw
 * start” or „Przestaw”, then „Zestaw”, „Ludzie”, „Budynki” and „Zapasy”, each edit one undo step that the
 * map draws as it lands. A closed player's start stays editable as data, but is placed and moved only once it is open.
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
  const lists = createStartLists(ctx, placing, scale, () => root);

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const closed = seatControl(view.script, entry) === 'closed';
    const start = view.starts.get(seat);
    const nodes: HTMLElement[] = [];

    // Where the player starts: at its headquarters.
    const position = element('div', 'editor-players__position');
    const where = element('span', '');
    // A player without a headquarters keeps what it holds: the line says how much stays.
    const held = view.holdings.get(seat)?.units ?? 0;
    write(
      where,
      start !== undefined
        ? formatMessage(own.position, { x: start.headquarters.hx, y: start.headquarters.hy })
        : held > 0
          ? formatMessage(pluralForm(held, own.noHeadquarters, bcp47Tag()), { count: held, place: own.place })
          : // A seat a person may take that owns no unit is a refusal of the game: the line says the fix.
            seatEligibility(view.script, entry).claimable && !closed
            ? own.noUnit
            : own.nowhere,
    );
    const armed = placing.armed() === seat;
    const place = button(start === undefined ? 'on-button on-button--primary' : 'on-button');
    place.setAttribute(KEY_ATTRIBUTE, START_KEYS.place);
    write(place, armed ? own.armed : start === undefined ? own.place : own.move);
    setAttribute(place, 'aria-pressed', String(armed));
    place.disabled = closed;
    setTip(place, closed ? own.closedTip : '');
    place.addEventListener('click', () => {
      if (placing.armed() === seat) ctx.map.cancel();
      else placing.arm(seat);
    });
    const tools = element('span', 'editor-players__tools');
    if (start !== undefined) {
      const show = button('editor-players__tool', GLYPH.center);
      show.setAttribute(KEY_ATTRIBUTE, START_KEYS.show);
      show.setAttribute('aria-label', own.show);
      setTip(show, own.show);
      const { hx, hy } = start.headquarters;
      show.addEventListener('click', () => ctx.centreOn(hx, hy));
      tools.append(show);
    }
    tools.append(place);
    position.append(where, tools);
    nodes.push(position);
    // What the start's edits leave where it stands.
    const outside = (): HTMLElement[] =>
      start === undefined || start.outside === 0
        ? []
        : [
            noteLine(
              formatMessage(pluralForm(start.outside, own.outside, bcp47Tag()), { count: start.outside }),
            ),
          ];
    nodes.push(...outside());

    // „Zestaw”.
    const matched = start === undefined ? null : kitOf(start);
    const lit: KitId | null = start === undefined ? placing.kitOf(view, seat) : matched;
    const kitNote = createNote();
    const giveKit = (kit: KitId): void => {
      const change = setKit(ctx.read().script, seat, kit, ground(seat), isHeadquarters);
      const refused =
        change === null ? refusals.noHeadquarters : placing.commit(ctx.read(), change, ['kit', { seat }]);
      if (refused !== null) kitNote.say(refused);
    };
    const kits = createSegmented(KIT_IDS, own.kitLabel, (kit) => {
      placing.chose(seat, kit);
      if (start === undefined) {
        show(ctx.read(), entry, true);
        return;
      }
      // A start the author built or changed is replaced only once they say so.
      const counts = startCounts(ctx, start);
      if (counts.other === 0 && matched !== null) {
        giveKit(kit);
        return;
      }
      const from = kits.element.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${START_KEYS.kit}.${kit}"]`);
      askFirst(ctx, scale(), {
        title: own.kitAskTitle,
        subtitle: seatText(ctx.words.players, view, seat, true),
        lines: [
          noteLine(
            formatMessage(counts.other === 0 ? own.kitAskTextPeople : own.kitAskText, {
              ...counts,
              kit: own.kits[kit].name,
            }),
          ),
          ...stockLine(start.headquarters.stock),
          ...countersLine(ctx, view, seat, null),
        ],
        confirm: own.kitAskReplace,
        run: () => giveKit(kit),
        back: () => {
          show(ctx.read(), entry, true);
          focusKey(root, `${START_KEYS.kit}.${matched ?? kit}`, from ?? root);
        },
      });
    });
    const kitOption = (kit: KitId) => ({ label: own.kits[kit].name, tooltip: own.kits[kit].note });
    kits.update({ modest: kitOption('modest'), usual: kitOption('usual'), rich: kitOption('rich') }, lit);
    kits.element.setAttribute(KEY_ATTRIBUTE, START_KEYS.kit);
    kits.element.tabIndex = -1;
    // The left and right arrows walk the kits, and never move the map.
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
    for (const [at, option] of [...kits.element.children].entries())
      option.setAttribute(KEY_ATTRIBUTE, `${START_KEYS.kit}.${KIT_IDS[at] ?? at}`);
    nodes.push(countedLabel(own.kit), kits.element, kitNote.element);
    nodes.push(
      noteLine(
        start === undefined ? own.kitFirst : matched === null ? own.kitChanged : own.kits[matched].note,
      ),
    );
    if (start !== undefined) nodes.push(...countersLine(ctx, view, seat, COUNTERS_KEY));

    nodes.push(...lists.draw(view, entry));
    root.replaceChildren(...nodes);

    // „Skopiuj start innym graczom”.
    const others = view.script.seats.length - 1;
    const copy = button('on-button');
    copy.setAttribute(KEY_ATTRIBUTE, START_KEYS.copy);
    write(copy, own.copy);
    copy.disabled = others < 1 || start === undefined;
    setTip(copy, start === undefined ? own.needsStart : '');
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
  function stockLine(stock: readonly { readonly count: number }[] | undefined): HTMLElement[] {
    const goods = stock?.reduce((sum, row) => sum + row.count, 0) ?? 0;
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
    // A control the redraw dropped hands the keyboard to its list's „Dodaj …”, or to „Postaw start”
    // where the list waits for a start.
    focusFirstKey(home, [key, `${list}.add`, START_KEYS.place], root);
  }

  return {
    element: root,
    copy: copyRoot,
    show: (view, entry) => show(view, entry),
  };
}
