import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  copyStart,
  KIT_IDS,
  type KitId,
  kitOf,
  playerStep,
  scriptEdit,
  seatControl,
  setKit,
} from '@open-northland/editor/players';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { createNote } from '../../shell/note.js';
import { countedLabel, noteLine, type PlayersContext } from './context.js';
import type { StartPlacing } from './placing.js';
import { startGround } from './start-ground.js';
import { createStartLists, LIST_KEYS } from './start-lists.js';
import { type PlayersView, seatText } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The keys of the start's controls, which an undo of their steps hands the keyboard to. */
export const START_KEYS = {
  place: 'start.place',
  kit: 'start.kit',
  ...LIST_KEYS,
  copy: 'start.copy',
} as const;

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
  const lists = createStartLists(ctx, placing, scale, () => root);

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const closed = seatControl(view.script, entry) === 'closed';
    const start = view.starts.get(seat);
    const owns = view.holdings.has(seat);
    const nodes: HTMLElement[] = [];

    // Where the player starts: at its headquarters.
    const position = element('div', 'editor-players__position');
    const where = element('span', '');
    write(
      where,
      start !== undefined
        ? formatMessage(own.position, { x: start.headquarters.hx, y: start.headquarters.hy })
        : owns
          ? own.noHeadquarters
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
    position.append(where, place);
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
    const kits = createSegmented(KIT_IDS, own.kitLabel, (kit) => {
      placing.chose(seat, kit);
      if (start === undefined) {
        show(ctx.read(), entry, true);
        return;
      }
      const change = setKit(ctx.read().script, seat, kit, ground(seat), isHeadquarters);
      const refused =
        change === null ? refusals.noHeadquarters : placing.commit(ctx.read(), change, ['kit', { seat }]);
      if (refused !== null) kitNote.say(refused);
    });
    const kitOption = (kit: KitId) => ({ label: own.kits[kit].name, tooltip: own.kits[kit].note });
    kits.update({ modest: kitOption('modest'), usual: kitOption('usual'), rich: kitOption('rich') }, lit);
    kits.element.setAttribute(KEY_ATTRIBUTE, START_KEYS.kit);
    kits.element.tabIndex = -1;
    // Each option keyed, so the keyboard stays on the one pressed as the block is drawn anew.
    for (const [at, option] of [...kits.element.children].entries())
      option.setAttribute(KEY_ATTRIBUTE, `${START_KEYS.kit}.${KIT_IDS[at] ?? at}`);
    nodes.push(countedLabel(own.kit), kits.element, kitNote.element);
    nodes.push(
      noteLine(
        start === undefined
          ? own.kitFirst
          : matched === null
            ? own.kitChanged
            : `${own.kits[matched].note} ${own.kitSize}`,
      ),
    );

    nodes.push(...lists.draw(view, entry));
    root.replaceChildren(...nodes);

    // „Skopiuj start innym graczom”.
    const others = view.script.seats.length - 1;
    const copy = button('on-button editor-players__copy');
    copy.setAttribute(KEY_ATTRIBUTE, START_KEYS.copy);
    write(copy, own.copy);
    copy.disabled = others < 1 || start === undefined;
    setTip(copy, start === undefined ? own.needsStart : '');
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
    copyRoot.replaceChildren(copy, copyNote.element, noteLine(own.copyNote), ...outside());
  }

  function show(view: PlayersView, entry: SeatEntry, force = false): void {
    const now = [entry, view.starts, view.script.seats, placing.armed()];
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
}
