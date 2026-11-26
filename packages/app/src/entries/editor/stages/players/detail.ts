import { type ScriptDocument, SEAT_LINE_KEYS, type Seat } from '@open-northland/data/map-format';
import {
  hiddenInMenu,
  playerStep,
  reopenedControl,
  type SeatControl,
  scriptEdit,
  setHiddenInMenu,
  setNeverDies,
} from '@open-northland/editor/players';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { createBansBlock } from './bans.js';
import { KEY_ATTRIBUTE, noteLine, type PlayersContext, switchRow } from './context.js';
import { createPapersBlock } from './papers.js';
import { controlName } from './seat-row.js';
import { type PlayersView, seatText } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The key of the button that opens a closed player. */
export const OPEN_KEY = 'detail.open';
/** The keys of the two „Dla wprawnych” switches. */
export const FLAG_KEYS = { neverDies: 'detail.neverDies', hideInMenu: 'detail.hideInMenu' } as const;

/** The selected player's start detail. */
export interface SeatDetail {
  readonly element: HTMLElement;
  /** Show `entry`'s detail, or the line that asks for a player; `remembered` is the control it had when
   *  it was closed this session. */
  show(view: PlayersView, entry: SeatEntry | null, remembered: SeatControl | undefined): void;
}

/**
 * The start detail of the selected player (UI.md "Start detail"): for a closed player first the note
 * that says what it holds and „Otwórz gracza”, then its papers, its map bans and „Dla wprawnych”, which
 * opens by itself while one of its switches is on.
 */
export function createSeatDetail(
  ctx: PlayersContext,
  events: { control(seat: Seat, control: SeatControl): void },
): SeatDetail {
  const own = ctx.words.players.detail;
  const root = element('section', 'editor-players__detail');
  const heading = element('h3', 'on-section editor-players__heading');
  const pick = noteLine(own.pick);
  const closed = element('div', 'editor-players__closed');
  const closedText = element('p', '');
  const closedTitle = element('b', '');
  write(closedTitle, own.closed.title);
  const closedBody = element('span', '');
  closedText.append(closedTitle, ' ', closedBody);
  const open = button('on-button');
  open.setAttribute(KEY_ATTRIBUTE, OPEN_KEY);
  closed.append(closedText, open);
  const papers = createPapersBlock(ctx);
  const bans = createBansBlock(ctx);

  const advanced = element('details', 'editor-players__advanced');
  const summary = element('summary', '');
  summary.setAttribute(KEY_ATTRIBUTE, 'detail.advanced');
  write(summary, own.advanced.title);
  const flag = (key: string, label: string, scriptKey: string, change: (seat: Seat, on: boolean) => void) => {
    const toggle = createSwitch(label, formatMessage(own.advanced.key, { key: scriptKey }), (on) => {
      if (shown !== null) change(shown.seat, on);
    });
    toggle.element.setAttribute(KEY_ATTRIBUTE, key);
    return { ...switchRow(label, '', toggle.element), toggle };
  };
  const neverDies = flag(
    FLAG_KEYS.neverDies,
    own.advanced.neverDies,
    SEAT_LINE_KEYS.neverDies,
    (seat, on) => {
      const script = ctx.model.main.script;
      ctx.commit(scriptEdit(playerStep('neverDies', { seat }), script, setNeverDies(script, seat, on)));
    },
  );
  const hidden = flag(FLAG_KEYS.hideInMenu, own.advanced.hidden, SEAT_LINE_KEYS.hideInMenu, (seat, on) => {
    const script = ctx.model.main.script;
    ctx.commit(scriptEdit(playerStep('hideInMenu', { seat }), script, setHiddenInMenu(script, seat, on)));
  });
  write(neverDies.note, own.advanced.neverDiesNote);
  advanced.append(summary, neverDies.row, hidden.row);
  root.append(heading, pick, closed, papers.element, bans.element, advanced);

  let shown: SeatEntry | null = null;
  let reopenAs: SeatControl = 'computer';
  open.addEventListener('click', () => {
    if (shown !== null) events.control(shown.seat, reopenAs);
  });
  /** The player last shown: the disclosure opens by itself for a new one while a switch is on, and a
   *  switch turned off leaves it as the author left it. */
  let openedFor: SeatEntry | null = null;

  return {
    element: root,
    show(view, entry, remembered) {
      shown = entry;
      const parts = [closed, papers.element, bans.element, advanced];
      setHidden(heading, entry === null);
      setHidden(pick, entry !== null || view.script.seats.length === 0);
      for (const part of parts) setHidden(part, entry === null);
      if (entry === null) return;
      const { seat } = entry;
      write(heading, formatMessage(own.heading, { player: seatText(ctx.words.players, view, seat) }));

      const isClosed = entry.type === 'none';
      setHidden(closed, !isClosed);
      if (isClosed) {
        const count = view.holdings.get(seat)?.units ?? 0;
        const holds =
          count === 0
            ? own.closed.nothing
            : formatMessage(own.closed.holds, {
                objects: formatMessage(pluralForm(count, ctx.words.players.objects, bcp47Tag()), { count }),
              });
        write(closedBody, `${own.closed.text} ${holds} ${own.closed.kept}`);
        reopenAs = remembered ?? reopenedControl(view.script, seat);
        write(open, formatMessage(own.closed.open, { control: controlName(ctx, reopenAs) }));
      }
      papers.show(view, entry);
      bans.show(view, entry);

      const dies = entry.neverDies === true;
      const hides = hiddenInMenu(view.script, seat);
      neverDies.toggle.update(dies, true);
      hidden.toggle.update(hides, true);
      write(
        hidden.note,
        view.script.lobby === undefined ? own.advanced.hiddenNoLobby : own.advanced.hiddenNote,
      );
      const on = dies || hides;
      if (openedFor?.seat !== seat) advanced.open = on;
      else if (on) advanced.open = true;
      openedFor = entry;
    },
  };
}
