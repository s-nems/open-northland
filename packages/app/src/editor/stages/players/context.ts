import type { Seat } from '@open-northland/data';
import type { Group, RuleId, UnitId } from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { PlayersEdit, SeatDeletion } from '@open-northland/editor/players';
import type { ScriptIndex } from '@open-northland/editor/rules';
import type { GoodIconPainter } from '../../../hud/dom/good-art.js';
import { button, element, write } from '../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { StartGhost, StartMark } from '../../marks/starts.js';
import type { MapPick } from '../../shell/armed.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import type { ShowPlace } from '../../shell/map/show-on-map.js';
import { shownMapText } from '../../shell/map-text.js';
import type { ToastActions } from '../../shell/toast.js';
import type { HexNames } from '../../view/hex-names.js';
import type { UnitPreview } from '../../view/unit-preview.js';
import type { PlayerChoices } from './choices.js';
import type { StartWorld } from './start-ground.js';
import type { PlayersView } from './view.js';

/** What the stage does on the map: its armed pick, the starts' marks and the ghost of the one being
 *  placed, and the units shown before the world has them. */
export interface PlayersMap {
  arm(pick: MapPick): void;
  cancel(): void;
  /** The editor world the view draws now, what names its things and the edges its walks step along. */
  world(): StartWorld & { readonly hexNames: HexNames; readonly groundEdges: Uint8Array };
  starts(marks: readonly StartMark[]): void;
  ghost(ghost: StartGhost | null): void;
  readonly units: UnitPreview;
  /** A player's colour on the map. */
  ownerColour(player: number): number;
}

/** What the parts of the Players stage read and do. */
export interface PlayersContext {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  /** What names what in the shown script, which the stage reads the rules through. */
  readonly rules: ScriptIndex;
  /** The shown scope as it stands now. */
  read(): PlayersView;
  /** Put `edit` in place as one undo step; an edit that changes nothing records none. `at` is the key of
   *  the control the edit came from: what the edit did to the teams is said beside it. Every commit
   *  clears what was said before. */
  commit(edit: PlayersEdit, at?: string): void;
  /** Put a seat's deletion in place as one undo step, the walls and gates it takes off the map with it. */
  deleteSeat(deletion: SeatDeletion): void;
  /** Say `text` beside the control of key `at` until the next commit. */
  tell(at: string, text: string): void;
  /** What is said beside the control of key `at`; empty for nothing. */
  told(at: string): string;
  /** Undo the last step, as Ctrl + Z does. */
  undo(): void;
  toast(text: string, actions?: ToastActions): void;
  /** Move the view to `place` and ring it, as „Pokaż na mapie” does. */
  showPlace: ShowPlace;
  /** Open rule `rule` in Reguły, leaving the way back here. */
  openRule(rule: RuleId): void;
  /** Open Reguły on the rules with a field left empty, leaving the way back here. */
  openUnfilled(): void;
  /** Select unit `id` in Obiekty and bring it into view, leaving the way back here. */
  openUnit(id: UnitId): void;
  /** Select `seat` with its detail on the computer's plan. */
  openPlan(seat: Seat): void;
  /** Open „Porównanie startów” in place of the stage's columns. */
  openCompare(): void;
  readonly map: PlayersMap;
  /** Paints a good's icon from the game's art. */
  readonly goodIcons: GoodIconPainter;
}

/** A part's title, with how many it holds after it where `count` is given. */
export function countedLabel(text: string, count?: number): HTMLElement {
  const title = element('h4', 'editor-players__label');
  write(title, text);
  if (count === undefined) return title;
  const counted = element('span', 'editor-players__count');
  write(counted, String(count));
  title.append(' ', counted);
  return title;
}

/** Rule `rule` by its number and label: „#12 „Atak””. */
export function ruleName(ctx: PlayersContext, rule: RuleId): string {
  const own = ctx.words.players.bans;
  const found = ctx.rules.rule(rule);
  const number = (found?.run ?? 0) + 1;
  const label = found?.rule.label;
  return label === undefined
    ? formatMessage(own.ruleNumber, { number })
    : formatMessage(own.rule, { number, label: shownMapText(label) });
}

/** Group `group` as a sentence names it: its name in quotes, or „nr 12” when it has none. */
export function groupTitle(words: EditorMessages, group: Pick<Group, 'label' | 'number'>): string {
  return group.label === undefined
    ? formatMessage(words.players.start.groupNumber, { number: group.number })
    : formatMessage(words.rules.vocabulary.values.quoted, { text: shownMapText(group.label) });
}

/** A link to rule `rule` by its number and label, which opens it in Reguły with the way back here. */
export function ruleLink(ctx: PlayersContext, rule: RuleId, key: string): HTMLElement {
  const link = button('editor-players__link editor-players__rule');
  link.setAttribute(KEY_ATTRIBUTE, key);
  write(link, ruleName(ctx, rule));
  link.addEventListener('click', () => ctx.openRule(rule));
  return link;
}

/** A quiet line of words that says what a part does. */
export function noteLine(text: string): HTMLElement {
  const line = element('p', 'editor-note');
  write(line, text);
  return line;
}

/** A switch beside its name, with the line under the name that says what it does. */
export function switchRow(
  name: string,
  note: string,
  toggle: HTMLElement,
): { readonly row: HTMLElement; readonly note: HTMLElement } {
  const row = element('div', 'editor-players__flag');
  const words = element('span', 'editor-players__flagwords');
  const caption = element('span', 'editor-players__flagname');
  write(caption, name);
  const line = element('small', 'editor-note');
  write(line, note);
  words.append(caption, line);
  row.append(words, toggle);
  return { row, note: line };
}

/** `choices` with `active` after them where they lack it, named by `label`. */
export function withHeld(
  choices: DropdownChoice<string>[],
  active: string,
  label: string,
): DropdownChoice<string>[] {
  return choices.some((choice) => choice.id === active) ? choices : [...choices, { id: active, label }];
}

/** A line beside a control that says what the last edit there did; it keeps no line while silent. */
export function noticeLine(): { readonly element: HTMLElement; show(text: string): void } {
  const line = element('p', 'editor-note editor-players__notice');
  line.setAttribute('role', 'status');
  return {
    element: line,
    show(text) {
      write(line, text);
      line.hidden = text === '';
    },
  };
}
