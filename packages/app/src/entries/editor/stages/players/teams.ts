import type { Seat } from '@open-northland/data/map-format';
import { element, setHidden, setStyleVar, write } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { seatChipOf } from '../../shell/seat-ink.js';
import { noteLine, noticeLine, type PlayersContext } from './context.js';
import { createRelationsGrid } from './grid.js';
import { createTeamPick } from './team-pick.js';
import { type PlayersView, seatName } from './view.js';

/** The key of a player's team select in this tab. */
export const teamKey = (seat: Seat): string => `teams.${seat}`;

/** The tab „Drużyny i stosunki”. */
export interface TeamsTab {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
  /** Hand the keyboard to the team select of `seat`, or to the grid's cell of the pair. */
  reveal(
    target: { readonly team: Seat } | { readonly from: Seat; readonly to: Seat; readonly key?: string },
  ): void;
  focusFirst(): void;
}

/** A seat's chip: its number on its lobby colour. */
export function seatBadge(view: PlayersView, seat: Seat): HTMLElement {
  const badge = element('span', 'editor-players__badge');
  const entry = view.script.seats.find((row) => row.seat === seat);
  if (entry !== undefined) {
    const chip = seatChipOf(entry.colour);
    setStyleVar(badge, '--editor-seat-fill', chip.fill);
    setStyleVar(badge, '--editor-seat-ink', chip.ink);
  }
  write(badge, String(seat));
  return badge;
}

/**
 * The tab „Drużyny i stosunki” (UI.md "Drużyny i stosunki"): each player's team select, a closed player
 * tagged „zamknięty”; then on a scenario the grid of attitudes with its pair editor, and on a skirmish
 * the line that says the teams decide.
 */
export function createTeamsTab(ctx: PlayersContext): TeamsTab {
  const own = ctx.words.players.teams;
  const root = element('div', 'editor-players__teams');
  const teamsTitle = element('h3', 'on-section');
  write(teamsTitle, own.title);
  const empty = noteLine(own.empty);
  const list = element('ul', 'editor-players__teamlist');
  const closedNote = noteLine(own.closedNote);
  const attitudesTitle = element('h3', 'on-section');
  write(attitudesTitle, own.attitudes);
  const skirmishNote = noteLine(own.skirmishNote);
  const grid = createRelationsGrid(ctx);
  root.append(
    teamsTitle,
    noteLine(own.note),
    empty,
    list,
    closedNote,
    attitudesTitle,
    skirmishNote,
    grid.element,
  );

  const picks = new Map<Seat, ReturnType<typeof teamRow>>();

  function show(view: PlayersView): void {
    const seats = [...view.script.seats].sort((a, b) => a.seat - b.seat);
    setHidden(empty, seats.length > 0);
    for (const [seat, held] of picks) {
      if (!seats.some((entry) => entry.seat === seat)) {
        held.row.remove();
        picks.delete(seat);
      }
    }
    const rows = seats.map((entry) => {
      const held = picks.get(entry.seat) ?? teamRow(entry.seat);
      picks.set(entry.seat, held);
      held.label.replaceChildren(seatBadge(view, entry.seat), seatName(view, entry));
      if (entry.type === 'none') {
        const tag = element('span', 'editor-players__tag');
        write(tag, own.closedTag);
        held.label.append(tag);
      }
      held.pick.show(view);
      held.notice.show(ctx.told(teamKey(entry.seat)));
      return held.row;
    });
    if (rows.some((row, at) => list.children[at] !== row) || list.children.length !== rows.length)
      list.replaceChildren(...rows);
    setHidden(closedNote, !seats.some((entry) => entry.type === 'none'));
    const scenario = view.kind === 'scenario';
    setHidden(attitudesTitle, seats.length === 0);
    setHidden(skirmishNote, scenario || seats.length === 0);
    setHidden(grid.element, !scenario || seats.length < 2);
    if (scenario) grid.show(view);
  }

  function teamRow(seat: Seat) {
    const row = element('li', 'editor-players__teamrow');
    const label = element('span', 'editor-players__who');
    const pick = createTeamPick(ctx, seat, teamKey(seat));
    const notice = noticeLine();
    row.append(label, pick.element, notice.element);
    return { row, label, pick, notice };
  }

  return {
    element: root,
    show,
    reveal(target) {
      show(ctx.read());
      if ('team' in target)
        root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${teamKey(target.team)}"]`)?.focus();
      else grid.reveal(target.from, target.to, target.key);
    },
    focusFirst() {
      root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}^="teams."]`)?.focus();
    },
  };
}
