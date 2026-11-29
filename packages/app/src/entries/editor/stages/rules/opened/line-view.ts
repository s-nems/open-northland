import { sentenceText } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setDisabled,
  setStyleVar,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { rovingGrid } from '../../../shell/grid.js';
import type { SeatChip } from '../../../shell/seat-ink.js';
import { GAP } from '../reading.js';
import { type OptionalPart, optionalLabel, sentenceNodes } from '../sentence-view.js';
import { type LineList, type LineView, slotFields } from './lines.js';

type Words = EditorMessages['rules']['opened'];
/** The words a line draws with: its slots' nouns, its chips' and tools' tips and its notes. */
export type LineWords = Pick<
  Words,
  | 'slotName'
  | 'optionalTip'
  | 'unshownTip'
  | 'flip'
  | 'flipTip'
  | 'flipWithout'
  | 'pauseTip'
  | 'shortcuts'
  | 'shortcutTips'
  | 'actionUp'
  | 'actionDown'
  | 'removeLine'
  | 'rawCondition'
  | 'rawAction'
  | 'notRun'
> & { readonly slots: Readonly<Record<string, string>> };

/** What a line's own controls do. An action moves one row up or down. */
export interface LineActions {
  remove(line: LineView): void;
  move(line: LineView, by: 1 | -1): void;
  shortcut(line: LineView, on: boolean): void;
  /** Open the popover of slot `field` from `anchor`, in the optional part `within`, which `shown` says
   *  the sentence shows. */
  slot(
    line: LineView,
    field: string,
    anchor: HTMLButtonElement,
    within: OptionalPart | null,
    shown: boolean,
  ): void;
  /** Flip flag `field`, which the line's words read. */
  flip(line: LineView, field: string): void;
}

export interface LineDeps {
  readonly words: LineWords;
  /** The lists whose lines move one place up or down. */
  readonly moves: ReadonlySet<LineList>;
  /** A seat's chip; undefined for a seat the roster lacks. */
  readonly seatChip: (seat: number) => SeatChip | undefined;
  readonly actions: LineActions;
  /** The button beside a slot of {@link LineView.pages}, named `label`, which opens its page; a list
   *  without it shows none. */
  readonly followPage?: {
    readonly label: string;
    run(line: LineView, field: string, from: HTMLButtonElement): void;
  };
}

/** Where a line stands among the lines of its list. */
interface LinePlace {
  /** Counted from 1, as the list shows it. */
  readonly number: number;
  readonly first: boolean;
  readonly last: boolean;
}

/** A drawn line, the view it shows and its controls in the order the arrows walk them. */
interface DrawnLine {
  readonly view: LineView;
  readonly item: HTMLLIElement;
  readonly controls: readonly HTMLElement[];
}

/** A field of a list's entry, `slots.2`, and the list's own field it stands in. */
const LIST_ENTRY = /\.\d+$/;

/** What an unfilled slot waits for, by its field, or by the words of the optional part it stands in,
 *  which name it better: a tribe beside a seat is „plemię”, a required one an animal species. An
 *  entry of a list is named as its list. */
export function slotNoun(
  words: Pick<LineWords, 'slots'>,
  field: string,
  within: OptionalPart | null,
): string {
  if (within !== null) return optionalLabel(within);
  const nouns: Readonly<Record<string, string | undefined>> = words.slots;
  return nouns[field] ?? nouns[field.replace(LIST_ENTRY, '')] ?? field;
}

/** The key a control of a line is found by once the rule is drawn anew: `conditions:2:remove`. */
export const lineKey = (list: LineList, index: number, control: string): string =>
  `${list}:${index}:${control}`;

const NOTES = { raw: { conditions: 'rawCondition', actions: 'rawAction' }, notRun: 'notRun' } as const;
/** „↑” „↓”: moving a line or a rule one place earlier or later. */
export const ARROWS = { up: '↑', down: '↓' } as const;

/**
 * One line of „Warunki” or „Skutki”: its sentence with every slot a control, a
 * required empty one in a dashed box named by what it waits for and a part left out as a quiet chip;
 * a shortcut's switch; „↑” „↓” for an action; its remove button. Under it the script names it writes,
 * shown while „Oryginalne nazwy” is on, and why the game reads it otherwise than its sentence.
 */
function drawLine(view: LineView, place: LinePlace, deps: LineDeps): DrawnLine {
  const { words, actions } = deps;
  const key = (control: string) => lineKey(view.list, view.index, control);
  const control = (className: string, name: string, html = ''): HTMLButtonElement => {
    const node = button(className, html);
    node.dataset.focus = key(name);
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
        const noun = slotNoun(words, part.field, within);
        if (part.text === null) slot.dataset.empty = '';
        write(slot, part.text ?? noun);
        // A filled slot is named by what it is as well as by what it holds: „grupa: 81”.
        if (part.text !== null)
          slot.setAttribute('aria-label', formatMessage(words.slotName, { noun, value: part.text }));
        const seat = view.seat(part.field);
        const chip = seat === undefined ? undefined : deps.seatChip(seat);
        if (chip !== undefined) {
          slot.dataset.seat = '';
          setStyleVar(slot, '--editor-seat', chip.fill);
        }
        slot.addEventListener('click', () => actions.slot(view, part.field, slot, within, within !== null));
        const { followPage } = deps;
        if (followPage === undefined || part.text === null || !view.pages.includes(part.field)) return slot;
        const go = control('editor-slot-go', `page:${part.field}`, GLYPH.arrow);
        go.setAttribute('aria-label', followPage.label);
        setTip(go, followPage.label);
        go.addEventListener('click', () => followPage.run(view, part.field, go));
        const pair = document.createDocumentFragment();
        pair.append(slot, go);
        return pair;
      },
      hidden(part) {
        const chip = control('editor-option', `chip:${part.field}`);
        write(chip, optionalLabel(part));
        setTip(chip, words.optionalTip);
        chip.addEventListener('click', () => actions.slot(view, part.field, chip, part, false));
        return chip;
      },
    }),
  );
  for (const field of view.unshown) {
    const chip = control('editor-option', `chip:${field}`);
    write(chip, slotNoun(words, field, null));
    setTip(chip, words.unshownTip);
    chip.addEventListener('click', () => actions.slot(view, field, chip, null, false));
    text.append(' ', chip);
  }
  for (const { field, sentence, from, to } of view.flips) {
    const flip = control('editor-option editor-option--flip', `flip:${field}`);
    // The chip names what it switches to, „⇄ śnieg”, or what it takes away; the tip reads the whole line.
    write(
      flip,
      to !== '' ? to : from !== '' ? formatMessage(words.flipWithout, { words: from }) : words.flip,
    );
    setTip(flip, formatMessage(words.flipTip, { sentence: sentenceText(sentence, GAP) }));
    flip.addEventListener('click', () => actions.flip(view, field));
    text.append(' ', flip);
  }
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
  for (const [at, { text: said, go }] of view.remarks.entries()) {
    if (go === undefined) {
      const line = element('small', 'editor-rule__remark');
      write(line, said);
      body.append(line);
      continue;
    }
    const link = control('editor-rule__remark editor-rule__remark--link', `remark:${at}`);
    write(link, said);
    link.addEventListener('click', () => go(link));
    body.append(link);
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
  if (deps.moves.has(view.list)) {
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
  return { view, item, controls: [...item.querySelectorAll<HTMLElement>('[data-focus]')] };
}

/** Everything a drawn line shows: a line with the same signature is drawn as it was. */
function lineSignature(view: LineView, place: LinePlace, deps: LineDeps): string {
  const seats = slotFields(view.sentence).map((field) => {
    const seat = view.seat(field);
    return seat === undefined ? null : (deps.seatChip(seat)?.fill ?? null);
  });
  const { list, index, sentence, names, note, pause, shortcut, flips, unshown, pages } = view;
  const remarks = view.remarks.map(({ text, go }) => [text, go !== undefined]);
  return JSON.stringify([
    list,
    index,
    place,
    sentence,
    names,
    note,
    pause,
    shortcut,
    flips,
    unshown,
    pages,
    remarks,
    seats,
  ]);
}

const DELETE_KEY = 'Delete';

export interface LineListView {
  readonly element: HTMLOListElement;
  /** Show `views`, keeping the item of each line drawn as it was. */
  update(views: readonly LineView[]): void;
}

/**
 * The lines of „Warunki” or „Skutki” as one tab stop walked with the arrows ({@link rovingGrid}). An
 * update draws only the lines whose words or place changed and leaves the rest in place, so a press
 * begun on one of them lands. Delete removes the line the keyboard stands on.
 */
export function createLineList(deps: LineDeps): LineListView {
  const list = element('ol', 'editor-rule__lines');
  let drawn: ReadonlyMap<string, DrawnLine> = new Map();
  let order: readonly DrawnLine[] = [];
  const grid = rovingGrid(list, () => order.map((line) => line.controls));
  list.addEventListener('keydown', (event) => {
    if (event.key !== DELETE_KEY || !(event.target instanceof Element)) return;
    const item = event.target.closest('li');
    const line = order.find((each) => each.item === item);
    if (line === undefined) return;
    event.preventDefault();
    deps.actions.remove(line.view);
  });
  return {
    element: list,
    update(views) {
      const next = new Map<string, DrawnLine>();
      order = views.map((view, at) => {
        const place = { number: at + 1, first: at === 0, last: at === views.length - 1 };
        const signature = lineSignature(view, place, deps);
        const line = drawn.get(signature) ?? drawLine(view, place, deps);
        next.set(signature, line);
        return line;
      });
      drawn = next;
      setChildren(
        list,
        order.map((line) => line.item),
      );
      grid.rest();
    },
  };
}
