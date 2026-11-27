import type { StageRefusals } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { refusalText, type SeatNaming } from '../../../content/map/refusal-text.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import { seatColourName } from '../shell/seat-ink.js';

/** Where a reason's fix is today: the rules with a field left empty, the roster of the Gracze stage
 *  where players are added, a player of it, or the empty field of a computer plan, by the seat and the
 *  field's path in its plan. */
export interface RefusalWays {
  readonly openUnfilled: () => void;
  readonly openRoster: () => void;
  readonly openSeat: (seat: number) => void;
  readonly openPlan: (seat: number, path: readonly (string | number)[]) => void;
}

export interface RefusalNotice {
  readonly element: HTMLElement;
  /** Say `refusals`, the first reason of each stage; hidden when there is none. */
  show(refusals: readonly StageRefusals[]): void;
}

/** A player as the editor names it: by its script number, its typed name or else its colour. */
export function editorSeats(model: MapModel): SeatNaming {
  return {
    number: (seat) => seat,
    name: (seat) => {
      const { script, strings } = model.main;
      const entry = script.seats.find((row) => row.seat === seat);
      if (entry === undefined) return undefined;
      const typed = entry.name === undefined ? '' : (strings.texts[entry.name]?.[model.meta.language] ?? '');
      return typed === '' ? seatColourName(entry.colour) : shownMapText(typed);
    },
    // Inside its stages the editor counts players as the script does, before the name.
    editor: false,
  };
}

/** The computer plan `stage`'s first reason is an empty field of, its seat and the field's path in
 *  it; null for any other reason. */
function emptyPlanField(stage: StageRefusals, model: MapModel) {
  const [first] = stage.refusals;
  if (first?.reason !== 'references.emptyField' || first.document !== 'script') return null;
  const [list, row, ...field] = first.path;
  const plan = list === 'computer' && typeof row === 'number' ? model.main.script.computer[row] : undefined;
  return plan === undefined ? null : { seat: plan.seat, field };
}

/** The way to the fix of a reason: what its button says, and where it leads. */
export interface RefusalWay {
  readonly label: 'openUnfilled' | 'openPlan' | 'openRoster' | 'openSeat';
  readonly run: () => void;
}

/**
 * The way to the fix of `stage`'s first reason where the editor has one: the rules with a field left
 * empty, a computer plan's empty field, the roster of a map without a player a person may take, or a
 * player without a unit; null for a reason with none. The
 * notice's buttons and a draft opened from the game's list both take it.
 */
export function refusalWay(stage: StageRefusals, model: MapModel, ways: RefusalWays): RefusalWay | null {
  const [first] = stage.refusals;
  if (first?.reason === 'references.emptyField' && first.document === 'script' && first.path[0] === 'folders')
    return { label: 'openUnfilled', run: ways.openUnfilled };
  const planField = emptyPlanField(stage, model);
  if (planField !== null)
    return { label: 'openPlan', run: () => ways.openPlan(planField.seat, planField.field) };
  if (first?.reason === 'playable.noPersonSeat') return { label: 'openRoster', run: ways.openRoster };
  if (first?.reason === 'playable.personSeatWithoutUnit') {
    const { seat } = first.params;
    return { label: 'openSeat', run: () => ways.openSeat(seat) };
  }
  return null;
}

/**
 * The rows of what the game refuses the map for, each stage's first reason as the game's list words
 * it, with the way to its fix where the editor has one. The notice over the map and „Zagraj” both
 * list them.
 */
export function refusalRows(
  refusals: readonly StageRefusals[],
  messages: EditorMessages,
  model: MapModel,
  ways: RefusalWays,
): HTMLElement[] {
  const words = messages.check.gameRefusals;
  const { missingSeat } = messages.shell;
  const seats = editorSeats(model);
  return refusals.map((stage) => {
    const row = element('li', 'editor-refusals__row');
    row.innerHTML = GLYPH.warning;
    const said = element('span', '');
    // An empty field of a computer plan is named by its plan and seat, not as a rule's.
    const seat = emptyPlanField(stage, model)?.seat;
    write(
      said,
      seat === undefined
        ? refusalText(stage, seats)
        : formatMessage(words.emptyPlan, { seat, name: seats.name(seat) ?? missingSeat }),
    );
    row.append(said);
    const way = refusalWay(stage, model, ways);
    if (way !== null) row.append(wayButton(words[way.label], way.run));
    return row;
  });
}

/**
 * The standing notice of a map the game will not load (UI.md "An editor map in the game's map list"):
 * the rows of what a start refuses it for.
 */
export function createRefusalNotice(
  messages: EditorMessages,
  model: MapModel,
  ways: RefusalWays,
): RefusalNotice {
  const notice = element('section', 'editor-refusals');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  const title = element('strong', 'editor-refusals__title');
  write(title, messages.check.gameRefusals.title);
  const list = element('ul', 'editor-refusals__list');
  notice.append(title, list);
  return {
    element: notice,
    show(refusals) {
      notice.hidden = refusals.length === 0;
      list.replaceChildren(...refusalRows(refusals, messages, model, ways));
    },
  };
}

function wayButton(label: string, run: () => void): HTMLButtonElement {
  const way = button('on-button editor-refusals__way');
  write(way, label);
  way.addEventListener('click', run);
  return way;
}
