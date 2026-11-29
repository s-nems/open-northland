import type { Seat } from '@open-northland/data/map-format';
import { seatControl, seatEligibility } from '@open-northland/editor/players';
import { readEnding } from '@open-northland/editor/rules';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { countedLabel, noteLine, type PlayersContext } from './context.js';
import { createRoom } from './room.js';
import { createTeams } from './teams.js';
import type { PlayersView } from './view.js';

/** The key of the link to how the match ends, which the way back from Reguły returns to. */
export const ENDING_KEY = 'ending.change';
/** The key of „Porównanie startów”, where the keyboard returns from the comparison. */
export const COMPARE_KEY = 'roster.compare';
/** The key of the link to the rules with a field left empty. */
const UNFILLED_KEY = 'roster.unfilled';

/** What belongs to every player of the map. */
export interface MapWide {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
  /** Whether something here waits to be put right: a person's player without a start, a scenario without
   *  a person, a rule with an empty field. */
  warned(view: PlayersView): boolean;
  /** Hand the keyboard to the team select of `seat`, to the pair of the relations, or to the control of
   *  `key`. */
  reveal(
    target:
      | { readonly team: Seat }
      | { readonly from: Seat; readonly to: Seat; readonly key?: string }
      | { readonly key: string },
  ): void;
  /** Hand the keyboard to the first control here. */
  focusIn(): void;
}

export interface MapWideDeps {
  readonly ctx: PlayersContext;
  /** Open Reguły on how the match ends, leaving the way back here. */
  readonly openEnding: () => void;
}

/**
 * „Cała mapa”, the right column while no player is selected: what waits to be put right, how the match
 * ends with the way to Skrypty, „Porównanie startów”, the room's settings, the teams and, on a scenario,
 * the relations. A sub-map says that the ending and the room belong to the main map.
 */
export function createMapWide(deps: MapWideDeps): MapWide {
  const { ctx } = deps;
  const own = ctx.words.players;
  const lobby = messages().mainMenu.lobby;
  const onSubMap = ctx.scope.subMap !== null;
  const root = element('section', 'editor-players__detail');
  const head = element('header', 'editor-players__detailhead');
  const heading = element('h3', 'on-section editor-players__heading');
  write(heading, own.list.map);
  head.append(heading);
  const body = element('div', 'editor-stage__body editor-players__detailbody');

  const status = element('p', 'editor-players__status');
  status.setAttribute('role', 'status');
  const statusText = element('span', '');
  const unfilledLink = button('editor-players__link');
  unfilledLink.setAttribute(KEY_ATTRIBUTE, UNFILLED_KEY);
  unfilledLink.addEventListener('click', () => ctx.openUnfilled());
  status.append(statusText, ' ', unfilledLink);

  const facts = element('div', '');
  const ending = element('div', 'editor-players__setting editor-players__setting--words');
  const endingChoice = element('b', '');
  const toRules = button('editor-players__link');
  write(toRules, own.ending.change);
  toRules.setAttribute(KEY_ATTRIBUTE, ENDING_KEY);
  toRules.addEventListener('click', () => deps.openEnding());
  const endingValue = element('span', 'editor-players__settingvalue');
  endingValue.append(endingChoice, toRules);
  ending.append(countedLabel(own.ending.line), endingValue);
  const starts = element('div', 'editor-players__setting');
  const compare = button('on-button');
  compare.setAttribute(KEY_ATTRIBUTE, COMPARE_KEY);
  write(compare, own.compare.open);
  compare.addEventListener('click', () => ctx.openCompare());
  starts.append(countedLabel(own.list.starts), compare);
  facts.append(ending, starts);
  if (onSubMap) {
    endingValue.replaceChildren(ctx.words.subMaps.ending);
    endingValue.classList.add('editor-note');
  }

  const room = createRoom(ctx);
  const roomBlock = element('section', 'editor-players__block');
  roomBlock.append(countedLabel(own.room.title), onSubMap ? noteLine(ctx.words.subMaps.room) : room.element);
  const teams = createTeams(ctx);
  body.append(status, facts, roomBlock, teams.element);
  root.append(head, body);

  /** What waits to be put right, as sentences; empty for nothing. */
  function waiting(view: PlayersView): string[] {
    const tag = bcp47Tag();
    const persons = view.script.seats.filter((entry) => seatEligibility(view.script, entry).claimable);
    const missing = persons.filter((entry) => !view.starts.has(entry.seat));
    const parts: string[] = [];
    if (missing.length > 0) {
      parts.push(
        formatMessage(pluralForm(missing.length, own.count.missing, tag), { count: missing.length }),
      );
      // The game starts a player at its first unit, so only a player with none blocks the load.
      if (missing.some((entry) => !view.holdings.has(entry.seat))) parts.push(own.count.unloadable);
    }
    // A closed person's seat reads closed, so it counts as none.
    if (
      view.kind === 'scenario' &&
      !view.script.seats.some((entry) => seatControl(view.script, entry) === 'human')
    )
      parts.push(formatMessage(own.count.noPerson, { human: lobby.human }));
    if (view.unfilled > 0)
      parts.push(formatMessage(pluralForm(view.unfilled, own.unfilled.line, tag), { count: view.unfilled }));
    return parts;
  }

  return {
    element: root,
    warned: (view) => waiting(view).length > 0,
    show(view) {
      const parts = waiting(view);
      setHidden(status, parts.length === 0);
      write(statusText, joinSentences(ctx.words.shell, parts));
      setHidden(unfilledLink, view.unfilled === 0);
      write(unfilledLink, formatMessage(own.unfilled.link, { count: view.unfilled }));
      if (!onSubMap) {
        const reading = readEnding(view.meta, view.script);
        const choice =
          reading.choice === 'eliminate' && view.kind === 'scenario'
            ? own.ending.choices.eliminateScenario
            : own.ending.choices[reading.choice];
        write(endingChoice, reading.waiting ? formatMessage(own.ending.waiting, { choice }) : choice);
        room.show(view);
      }
      teams.show(view);
    },
    reveal(target) {
      if ('team' in target || 'from' in target) teams.reveal(target);
      else focusKey(root, target.key, root);
    },
    focusIn() {
      const first = [...body.querySelectorAll<HTMLElement>('button:not([disabled])')].find(
        (control) => control.closest('[hidden]') === null,
      );
      (first ?? root).focus();
    },
  };
}
