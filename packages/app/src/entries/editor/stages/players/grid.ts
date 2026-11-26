import { LOCK_LINE_KEYS, type Seat } from '@open-northland/data/map-format';
import {
  type LockKind,
  lockOn,
  playerStep,
  type Stance,
  scriptEdit,
  setLock,
  setStance,
  stanceOf,
  teamOf,
} from '@open-northland/editor/players';
import { button, element, setAttribute, setStyleVar, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented, type Segmented } from '../../../../hud/dom/parts/segmented.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { rovingGrid } from '../../shell/grid.js';
import { noteLine, noticeLine, type PlayersContext, switchRow } from './context.js';
import { seatBadge } from './teams.js';
import { type PlayersView, seatName, seatText } from './view.js';

const STANCES: readonly Stance[] = ['friend', 'neutral', 'enemy'];
/** The locks the author switches, in the disclosure's order. */
const SWITCHED_LOCKS = ['notChangeable', 'hide', 'hideDetails'] as const satisfies readonly LockKind[];
/** The lock a converted map carries that the game does not read: shown, never switched. */
const READ_ONLY_LOCK: LockKind = 'noFirstSeenMessage';

export const cellKey = (from: Seat, to: Seat): string => `grid.${from}.${to}`;
/** The key a change in the pair editor is said under. */
const PAIR_KEY = 'pair';
/** The key of a lock's switch in the pair editor. */
export const lockKey = (kind: string): string => `pair.lock.${kind}`;
/** The key of the switch „w obie strony”. */
export const BOTH_KEY = 'pair.both';

/** The grid of attitudes with its pair editor. */
export interface RelationsGrid {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
  /** Select the pair and hand the keyboard to the control of `key` in its editor, or to its cell. */
  reveal(from: Seat, to: Seat, key?: string): void;
}

/**
 * „Stosunki” of a scenario (UI.md "Drużyny i stosunki"): a grid, rows who and columns toward whom, its
 * cells „P”, „N” and „W” told apart by letter and outline as well as colour, its headers staying in
 * view; one tab stop walked with the arrows, and a click or Enter selects the pair. Under it the pair
 * editor: the three attitudes, „w obie strony” and „Blokady tej pary”, for team mates too, so an ally
 * may be locked; beside the attitudes it says which teams a change made or broke up. Every change is
 * one undo step.
 */
export function createRelationsGrid(ctx: PlayersContext): RelationsGrid {
  const own = ctx.words.players.teams;
  const root = element('div', 'editor-players__relations');
  // Holds the keyboard while a pair it was on is drawn anew without that control.
  root.tabIndex = -1;
  const scroll = element('div', 'editor-players__gridbox');
  const table = element('table', 'editor-players__grid');
  table.setAttribute('aria-label', own.gridLabel);
  scroll.append(table);
  const legend = element('p', 'editor-players__legend');
  const pair = element('div', 'editor-players__pair');
  root.append(noteLine(own.gridNote), scroll, legend, pair);
  const roving = rovingGrid(table, () =>
    [...table.querySelectorAll('tbody tr')].map((line) => [
      ...line.querySelectorAll<HTMLElement>('.editor-players__cell'),
    ]),
  );

  /** The selected pair, and pairs whose directions the author set apart this session. */
  let selected: { readonly from: Seat; readonly to: Seat } | null = null;
  const apart = new Set<string>();
  const pairId = (a: Seat, b: Seat) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  let drawnGrid: readonly unknown[] = [];
  let drawnPair: readonly unknown[] = [];

  const commitStance = (from: Seat, to: Seat, stance: Stance, both: boolean): void => {
    const script = ctx.model.main.script;
    ctx.commit(
      scriptEdit(playerStep('stance', { from, to }), script, setStance(script, from, to, stance, both)),
      PAIR_KEY,
    );
  };

  function drawGrid(view: PlayersView): void {
    const seats = [...view.script.seats].sort((a, b) => a.seat - b.seat).map((entry) => entry.seat);
    const head = element('tr', '');
    const corner = element('th', 'editor-players__corner');
    write(corner, own.corner);
    head.append(corner);
    for (const seat of seats) {
      const th = element('th', '');
      th.scope = 'col';
      th.append(seatBadge(view, seat));
      head.append(th);
    }
    const body = seats.map((from) => {
      const tr = element('tr', '');
      const th = element('th', 'editor-players__rowhead');
      th.scope = 'row';
      const entry = view.script.seats.find((row) => row.seat === from);
      th.append(seatBadge(view, from), entry === undefined ? '' : seatName(view, entry));
      tr.append(th);
      for (const to of seats) {
        const td = element('td', '');
        if (from === to) td.className = 'editor-players__self';
        else td.append(cell(view, from, to));
        tr.append(td);
      }
      return tr;
    });
    const thead = element('thead', '');
    thead.append(head);
    const tbody = element('tbody', '');
    tbody.append(...body);
    table.replaceChildren(thead, tbody);
    // The row names take the room the cells leave in the panel.
    setStyleVar(table, '--editor-players-seats', String(seats.length));
    roving.rest();
    legend.replaceChildren(
      ...STANCES.map((stance) => {
        const item = element('span', '');
        const sample = element('i', 'editor-players__cell');
        sample.dataset.stance = stance;
        write(sample, own.letters[stance]);
        item.append(sample, ctx.choices.stance(stance));
        return item;
      }),
    );
  }

  function cell(view: PlayersView, from: Seat, to: Seat): HTMLElement {
    const stance = stanceOf(view.script, from, to);
    const control = button('editor-players__cell');
    control.dataset.stance = stance;
    control.setAttribute(KEY_ATTRIBUTE, cellKey(from, to));
    write(control, own.letters[stance]);
    const team = teamOf(view.teams, from);
    const together = team?.includes(to) === true;
    const label = formatMessage(own.cell, {
      from: seatText(ctx.words.players, view, from, true),
      to: seatText(ctx.words.players, view, to),
      stance: ctx.choices.stance(stance),
    });
    const said = together ? `${label} ${own.cellTeam}` : label;
    control.setAttribute('aria-label', said);
    setTip(control, said);
    const chosen =
      selected !== null &&
      ((selected.from === from && selected.to === to) ||
        (selected.from === to && selected.to === from && !apart.has(pairId(from, to))));
    setAttribute(control, 'aria-pressed', String(chosen));
    control.addEventListener('click', () => pick(from, to));
    return control;
  }

  function drawPair(view: PlayersView): void {
    if (
      selected === null ||
      !view.script.seats.some((entry) => entry.seat === selected?.from) ||
      !view.script.seats.some((entry) => entry.seat === selected?.to)
    ) {
      selected = null;
      pair.replaceChildren(noteLine(own.pickPair));
      return;
    }
    const { from, to } = selected;
    const players = {
      a: seatText(ctx.words.players, view, from, true),
      b: seatText(ctx.words.players, view, to),
    };
    const title = element('p', 'editor-players__pairtitle');
    write(title, formatMessage(own.pair, players));
    const together = teamOf(view.teams, from)?.includes(to) === true;
    const there = stanceOf(view.script, from, to);
    const back = stanceOf(view.script, to, from);
    const both = there === back && !apart.has(pairId(from, to));
    const nodes: HTMLElement[] = [title];
    if (together) nodes.push(noteLine(formatMessage(own.inTeam, players)));
    const strip = (a: Seat, b: Seat, stance: Stance, together: boolean): Segmented<Stance> => {
      const segments = createSegmented<Stance>(
        STANCES,
        formatMessage(own.direction, directionWords(view, a, b)),
        (next) => commitStance(a, b, next, together),
      );
      // Each attitude keyed, so the keyboard stays on the one pressed once the pair is drawn anew.
      for (const [at, choice] of segments.element.querySelectorAll('button').entries())
        choice.setAttribute(KEY_ATTRIBUTE, `pair.${a}.${b}.${STANCES[at]}`);
      const options = Object.fromEntries(STANCES.map((each) => [each, { label: ctx.choices.stance(each) }]));
      segments.update(options as Readonly<Record<Stance, { label: string }>>, stance);
      return segments;
    };
    if (both) nodes.push(strip(from, to, there, true).element);
    else {
      for (const [a, b, stance] of [
        [from, to, there],
        [to, from, back],
      ] as const) {
        const line = element('div', 'editor-players__direction');
        const words = element('span', '');
        write(words, formatMessage(own.direction, directionWords(view, a, b)));
        line.append(words, strip(a, b, stance, false).element);
        nodes.push(line);
      }
    }
    const bothSwitch = createSwitch(own.bothWays, own.bothWaysNote, (on) => {
      if (!on) {
        apart.add(pairId(from, to));
        drawnPair = [];
        show(ctx.read());
        return;
      }
      apart.delete(pairId(from, to));
      const script = ctx.model.main.script;
      const next = setStance(script, from, to, stanceOf(script, from, to), true);
      ctx.commit(
        scriptEdit(playerStep('bothWays', { a: Math.min(from, to), b: Math.max(from, to) }), script, next),
        PAIR_KEY,
      );
      drawnPair = [];
      show(ctx.read());
    });
    bothSwitch.element.setAttribute(KEY_ATTRIBUTE, BOTH_KEY);
    bothSwitch.update(both, true);
    const notice = noticeLine();
    notice.show(ctx.told(PAIR_KEY));
    nodes.push(
      notice.element,
      switchRow(own.bothWays, own.bothWaysNote, bothSwitch.element).row,
      locks(view, from, to),
    );
    pair.replaceChildren(...nodes);
  }

  function directionWords(view: PlayersView, a: Seat, b: Seat) {
    return { from: seatText(ctx.words.players, view, a, true), to: seatText(ctx.words.players, view, b) };
  }

  function locks(view: PlayersView, a: Seat, b: Seat): HTMLElement {
    const box = element('details', 'editor-players__advanced');
    const summary = element('summary', '');
    summary.setAttribute(KEY_ATTRIBUTE, 'pair.locks');
    const on = SWITCHED_LOCKS.filter((kind) => lockOn(view.script, kind, a, b));
    write(
      summary,
      on.length === 0 ? own.locks.title : formatMessage(own.locks.counted, { count: on.length }),
    );
    box.open = on.length > 0 || openLocks.has(pairId(a, b));
    box.addEventListener('toggle', () => {
      if (box.open) openLocks.add(pairId(a, b));
      else openLocks.delete(pairId(a, b));
    });
    box.append(summary);
    const game = messages().hud;
    const window = { diplomacy: game.diplomacy, blocked: game.diplomacyWindow.blocked.details };
    for (const kind of SWITCHED_LOCKS) {
      const label = formatMessage(own.locks[kind], window);
      const toggle = createSwitch(
        label,
        formatMessage(own.locks.key, { key: LOCK_LINE_KEYS[kind] }),
        (next) => {
          const script = ctx.model.main.script;
          const step = playerStep('lock', { a: Math.min(a, b), b: Math.max(a, b), kind });
          ctx.commit(scriptEdit(step, script, setLock(script, kind, a, b, next)));
        },
      );
      toggle.element.setAttribute(KEY_ATTRIBUTE, lockKey(kind));
      toggle.update(lockOn(view.script, kind, a, b), true);
      box.append(switchRow(label, formatMessage(own.locks.notes[kind], window), toggle.element).row);
    }
    if (lockOn(view.script, READ_ONLY_LOCK, a, b)) box.append(noteLine(own.locks.firstSeen));
    box.append(noteLine(own.locks.note));
    return box;
  }

  /** The pairs whose locks the author opened this session. */
  const openLocks = new Set<string>();

  function show(view: PlayersView): void {
    const key = focusedKey(root);
    const gridNow = [
      view.script.seats,
      view.script.relations,
      view.teams,
      view.strings,
      selected,
      apart.size,
    ];
    if (!gridNow.every((held, at) => held === drawnGrid[at])) {
      drawnGrid = gridNow;
      drawGrid(view);
    }
    const pairNow = [
      view.script.seats,
      view.script.relations,
      view.script.relationLocks,
      view.teams,
      view.strings,
      selected,
      ctx.told(PAIR_KEY),
    ];
    if (!pairNow.every((held, at) => held === drawnPair[at])) {
      drawnPair = pairNow;
      drawPair(view);
    }
    if (key === null || root.contains(document.activeElement)) return;
    // A control the pair no longer shows gives the keyboard to the pair's cell.
    const cell =
      selected === null
        ? null
        : root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${cellKey(selected.from, selected.to)}"]`);
    focusKey(root, key, cell ?? root);
  }

  /** Select the pair, keep the keyboard on its cell and bring its editor into view. */
  function pick(from: Seat, to: Seat): void {
    selected = { from, to };
    drawnGrid = [];
    drawnPair = [];
    show(ctx.read());
    root
      .querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${cellKey(from, to)}"]`)
      ?.focus({ preventScroll: true });
    pair.scrollIntoView({ block: 'nearest' });
  }

  return {
    element: root,
    show,
    reveal(from, to, key) {
      selected = { from, to };
      drawnGrid = [];
      drawnPair = [];
      show(ctx.read());
      focusKey(root, key ?? cellKey(from, to), root);
    },
  };
}
