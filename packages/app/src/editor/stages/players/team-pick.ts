import type { Seat } from '@open-northland/data';
import { playerStep, scriptEdit, setTeam, teamChange, teamOf } from '@open-northland/editor/players';
import { element, setTip } from '../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../hud/dom/parts/dropdown.js';
import { type EditorMessages, joinSentences } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../controls/control-key.js';
import { seatNaming, seatText } from '../../shell/seat-ink.js';
import type { PlayersContext } from './context.js';
import type { PlayersView } from './view.js';

const NO_TEAM = 'none';
const TEAM_PREFIX = 'team.';
const WITH_PREFIX = 'with.';

/** A player's team select. */
export interface TeamPick {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
}

/**
 * The team select of `seat`: „bez drużyny”, each team the relations make by its
 * number, and a new team with each player in none, since a team of one is no team the format can hold.
 * A pick writes the relations of one undo step.
 */
export function createTeamPick(ctx: PlayersContext, seat: Seat, key: string): TeamPick {
  const own = ctx.words.players;
  const label = formatMessage(own.row.teamLabel, { seat });
  const dropdown = dropdownControl<string>({
    label,
    className: 'on-res-select',
    entries: [],
    active: NO_TEAM,
    onPick(id) {
      const view = ctx.read();
      const mates = id.startsWith(TEAM_PREFIX)
        ? (view.teams[Number(id.slice(TEAM_PREFIX.length))] ?? [])
        : id.startsWith(WITH_PREFIX)
          ? [Number(id.slice(WITH_PREFIX.length))]
          : [];
      const others = mates.filter((mate) => mate !== seat);
      const next = setTeam(view.script, view.kind, seat, others);
      ctx.commit(scriptEdit(playerStep('team', { seat }), view.script, next), key);
    },
  });
  dropdown.button.setAttribute(KEY_ATTRIBUTE, key);
  const root = element('span', 'on-res-field editor-players__select');
  root.append(dropdown.root);
  setTip(root, label);
  return {
    element: root,
    show(view) {
      const teamWord = messages().mainMenu.lineup.team;
      const held = teamOf(view.teams, seat);
      const entries: DropdownChoice<string>[] = [
        { id: NO_TEAM, label: own.team.none },
        ...view.teams.map((_, at) => ({
          id: `${TEAM_PREFIX}${at}`,
          label: formatMessage(teamWord, { n: at + 1 }),
        })),
        ...view.script.seats
          .filter((entry) => entry.seat !== seat && teamOf(view.teams, entry.seat) === undefined)
          .map((entry) => ({
            id: `${WITH_PREFIX}${entry.seat}`,
            label: formatMessage(own.team.with, {
              player: seatText(ctx.words.shell, entry.seat, seatNaming(view, entry.seat)),
            }),
          })),
      ];
      dropdown.setEntries(entries);
      dropdown.setActive(held === undefined ? NO_TEAM : `${TEAM_PREFIX}${view.teams.indexOf(held)}`);
    },
  };
}

/** What a change from `before` to `after` did to the teams, in words naming the players: the teams it
 *  made and broke up, and whether the teams took other numbers; empty when it did nothing to them. */
export function teamNotice(all: EditorMessages, before: PlayersView, after: PlayersView): string {
  const words = all.players;
  const change = teamChange(before.teams, after.teams);
  const players = (view: PlayersView, team: readonly Seat[]) =>
    team.map((seat) => seatText(all.shell, seat, seatNaming(view, seat))).join(all.shell.listJoiner);
  return joinSentences(all.shell, [
    ...change.formed.map((team) => formatMessage(words.team.formed, { players: players(after, team) })),
    ...change.broken.map((team) => formatMessage(words.team.broken, { players: players(before, team) })),
    ...(change.renumbered ? [words.team.renumbered] : []),
  ]);
}
