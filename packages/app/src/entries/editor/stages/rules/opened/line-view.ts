import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setStyleVar,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { SeatChip } from '../names.js';
import { type OptionalPart, optionalLabel, sentenceNodes } from '../sentence-view.js';
import type { LineList, LineView } from './lines.js';

type Words = EditorMessages['rules']['opened'];

/** What a line's own controls do. An action moves one row up or down. */
export interface LineActions {
  remove(line: LineView): void;
  move(line: LineView, by: 1 | -1): void;
  shortcut(line: LineView, on: boolean): void;
}

export interface LineDeps {
  readonly words: Words;
  /** A seat's chip; undefined for a seat the roster lacks. */
  readonly seatChip: (seat: number) => SeatChip | undefined;
  readonly actions: LineActions;
}

/** Where a line stands among the lines of its list. */
export interface LinePlace {
  /** Counted from 1, as the list shows it. */
  readonly number: number;
  readonly first: boolean;
  readonly last: boolean;
}

/** A drawn line and its controls in the order the arrows walk them. */
export interface DrawnLine {
  readonly item: HTMLLIElement;
  readonly controls: readonly HTMLElement[];
}

/** What an unfilled slot waits for, by its field, or by the words of the optional part it stands in,
 *  which name it better: a tribe beside a seat is „plemię”, a required one an animal species. */
export function slotNoun(words: Words, field: string, within: OptionalPart | null): string {
  if (within !== null) return optionalLabel(within);
  const nouns: Readonly<Record<string, string | undefined>> = words.slots;
  return nouns[field] ?? field;
}

/** The key a control of a line is found by once the rule is drawn anew: `conditions:2:remove`. */
export const lineKey = (list: LineList, index: number, control: string): string =>
  `${list}:${index}:${control}`;

const NOTES = { raw: { conditions: 'rawCondition', actions: 'rawAction' }, notRun: 'notRun' } as const;
/** „↑” „↓”: moving a line or a rule one place earlier or later. */
export const ARROWS = { up: '↑', down: '↓' } as const;

/**
 * One line of „Warunki” or „Skutki” (UI.md "Opened rule"): its sentence with every slot a control, a
 * required empty one in a dashed box named by what it waits for and a part left out as a quiet chip;
 * a shortcut's switch; „↑” „↓” for an action; its remove button. Under it the script names it writes,
 * shown while „Oryginalne nazwy” is on, and why the game reads it otherwise than its sentence.
 */
export function drawLine(view: LineView, place: LinePlace, deps: LineDeps): DrawnLine {
  const { words, actions } = deps;
  const key = (control: string) => lineKey(view.list, view.index, control);
  const controls: HTMLElement[] = [];
  const control = (className: string, name: string, html = ''): HTMLButtonElement => {
    const node = button(className, html);
    node.dataset.focus = key(name);
    controls.push(node);
    return node;
  };

  const item = element('li', 'editor-rule__line');
  item.dataset.line = key('line');
  if (view.pause) {
    item.dataset.pause = '';
    setTip(item, words.pauseTip);
  }
  const count = element('span', 'editor-rule__count');
  write(count, `${place.number}.`);
  const text = element('span', 'editor-rule__text');
  text.append(
    ...sentenceNodes(view.sentence, {
      slot(part, within) {
        const slot = control('editor-slot', `slot:${part.field}`);
        slot.dataset.field = part.field;
        if (part.text === null) slot.dataset.empty = '';
        write(slot, part.text ?? slotNoun(words, part.field, within));
        const seat = view.seat(part.field);
        const chip = seat === undefined ? undefined : deps.seatChip(seat);
        if (chip !== undefined) {
          slot.dataset.seat = '';
          setStyleVar(slot, '--editor-seat', chip.fill);
        }
        setDisabled(slot, true);
        setTip(slot, words.slotNotBuilt);
        return slot;
      },
      hidden(part) {
        const chip = control('editor-option', `chip:${part.field}`);
        write(chip, optionalLabel(part));
        setDisabled(chip, true);
        setTip(chip, words.optionalTip);
        return chip;
      },
    }),
  );
  const body = element('div', 'editor-rule__words');
  body.append(text);
  if (view.shortcut !== null) {
    const { shortcut, on } = view.shortcut;
    const toggle = control('editor-option editor-option--toggle', 'shortcut');
    write(toggle, words.shortcuts[shortcut]);
    setAttribute(toggle, 'aria-pressed', String(on));
    setTip(toggle, words.shortcutTips[shortcut]);
    toggle.addEventListener('click', () => actions.shortcut(view, !on));
    body.append(' ', toggle);
  }
  const names = element('small', 'editor-rule__op');
  write(names, view.names.join(' + '));
  body.append(names);
  if (view.note !== null) {
    const note = element('small', 'editor-rule__note');
    write(note, words[view.note === 'raw' ? NOTES.raw[view.list] : NOTES.notRun]);
    body.append(note);
  }

  const tools = element('span', 'editor-rule__tools');
  if (view.list === 'actions') {
    const move = (name: 'up' | 'down', by: 1 | -1, edge: boolean): HTMLButtonElement => {
      const label = name === 'up' ? words.actionUp : words.actionDown;
      const arrow = control('editor-rule__tool', name);
      write(arrow, ARROWS[name]);
      arrow.setAttribute('aria-label', label);
      setTip(arrow, label);
      setDisabled(arrow, edge);
      arrow.addEventListener('click', () => {
        if (!edge) actions.move(view, by);
      });
      return arrow;
    };
    tools.append(move('up', -1, place.first), move('down', 1, place.last));
  }
  const remove = control('editor-rule__tool', 'remove', GLYPH.close);
  remove.setAttribute('aria-label', words.removeLine);
  setTip(remove, words.removeLine);
  remove.addEventListener('click', () => actions.remove(view));
  tools.append(remove);
  item.append(count, body, tools);
  return { item, controls };
}
