import { GAP, type OptionalPart, sentenceText, slotFields } from '@open-northland/editor/rules';
import { GLYPH } from '../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setDisabled,
  setStyleVar,
  setTip,
  write,
} from '../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage } from '../../i18n/index.js';
import { rovingGrid } from '../controls/grid.js';
import { SHELL_GLYPH } from '../shell/glyphs.js';
import { showOnMapButton } from '../shell/map/show-on-map.js';
import type { SeatChip } from '../shell/seat-ink.js';
import { followLineDrag, GRIP_CLASS } from './line-drag.js';
import type { LineList, LineView } from './lines.js';
import { optionalLabel, sentenceNodes } from './sentence-view.js';

type Words = EditorMessages['rules']['opened'];
/** The words a line draws with: its slots' nouns, its chips' and tools' tips and its notes. */
export type LineWords = Pick<
  Words,
  | 'slotName'
  | 'optionalTip'
  | 'unshownTip'
  | 'choiceTip'
  | 'flip'
  | 'flipTip'
  | 'flipWithout'
  | 'families'
  | 'familyTip'
  | 'pauseTip'
  | 'shortcuts'
  | 'shortcutTips'
  | 'removeLine'
> & { readonly slots: Readonly<Record<string, string>> };

/** What a line's own controls do. */
export interface LineActions {
  remove(line: LineView): void;
  /** Move the line one row up or down; the index it starts at then, null where it stayed. */
  move(line: LineView, by: 1 | -1): number | null;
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
  /** Flip flag `field`, which the line's words read or one of its options holds. */
  flip(line: LineView, field: string): void;
}

export interface LineDeps {
  readonly words: LineWords;
  /** A seat's chip; undefined for a seat the roster lacks. */
  readonly seatChip: (seat: number) => SeatChip | undefined;
  readonly actions: LineActions;
  /** The button beside a slot of {@link LineView.leads}, named `label`, which goes where the slot
   *  leads; a list without it shows none. */
  readonly follow?: {
    readonly label: string;
    run(line: LineView, field: string, from: HTMLButtonElement): void;
  };
  /** The grip a line is dragged by, named `label`, to place `to` of its list, counted without it; with
   *  Alt and the up or down arrow the line moves one place. `fits` says whether a line may land at a
   *  place, every place where absent; a line `fixed` holds in place has no grip and does not move. */
  readonly handle: {
    readonly label: string;
    drop(line: LineView, to: number): void;
    fits?(line: LineView, to: number): boolean;
    fixed?(line: LineView): boolean;
    /** Hears of the line a drag carries, which another list may take, and of null once it ended. */
    carry?(line: LineView | null): void;
  };
  /** Opens the chooser that switches a line of a family to another kind of it, from the chip `from`;
   *  a list without it shows none. */
  readonly family?: (line: LineView, from: HTMLButtonElement) => void;
  /** The tool that copies a line right below it, named `label`; `refused` gives why a line has no copy,
   *  shown in place of the name on a line whose tool stays off. A list without it shows none. */
  readonly duplicate?: {
    readonly label: string;
    refused(line: LineView): string | null;
    run(line: LineView): void;
  };
  /** The button beside a filled slot that names a place, or a group with members on the map, which
   *  moves the view there; a list without it shows none. */
  readonly showOnMap?: {
    readonly words: EditorMessages['shell'];
    /** What shows slot `field` of `line` on the map; null where it names nothing there. */
    at(line: LineView, field: string): (() => void) | null;
  };
}

/** Where a line stands among the lines of its list. */
interface LinePlace {
  /** Counted from 1, as the list shows it. */
  readonly number: number;
}

/** A drawn line, the view it shows and its controls in the order the arrows walk them. */
interface DrawnLine {
  readonly view: LineView;
  readonly item: HTMLLIElement;
  readonly controls: readonly HTMLElement[];
}

const DELETE_KEY = 'Delete';
/** The name of the chip that switches a line to another kind of its family, among the line's controls. */
export const FAMILY_CONTROL = 'family';
/** The keys that move a line one place, as `aria-keyshortcuts` names them. */
const MOVE_SHORTCUTS = 'Alt+ArrowUp Alt+ArrowDown';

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

/**
 * One line of „Warunki” or „Skutki”: its sentence with every slot a control, a
 * required empty one in a dashed box named by what it waits for and a part left out as a quiet chip;
 * a shortcut's switch; the grip it is dragged by before its number; its duplicate and remove buttons.
 * Under it the script names it writes, shown while „Oryginalne nazwy” is on.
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
  if (view.follows === true) item.dataset.follows = '';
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
        const beside: HTMLElement[] = [];
        const { follow, showOnMap } = deps;
        if (follow !== undefined && part.text !== null && view.leads.includes(part.field)) {
          const go = control('editor-slot-go', `lead:${part.field}`, GLYPH.arrow);
          go.setAttribute('aria-label', follow.label);
          setTip(go, follow.label);
          go.addEventListener('click', () => follow.run(view, part.field, go));
          beside.push(go);
        }
        const show = part.text === null ? null : (showOnMap?.at(view, part.field) ?? null);
        if (showOnMap !== undefined && show !== null && part.text !== null) {
          const shown = showOnMapButton(showOnMap.words, show, part.text);
          shown.dataset.focus = key(`show:${part.field}`);
          beside.push(shown);
        }
        if (beside.length === 0) return slot;
        // One box keeps the buttons centred on the slot and on its line when the sentence wraps.
        const pair = element('span', 'editor-slot-pair');
        pair.append(slot, ...beside);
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
    setTip(chip, view.unshownTips?.[field] ?? words.unshownTip);
    chip.addEventListener('click', () => actions.slot(view, field, chip, null, false));
    text.append(' ', chip);
  }
  for (const field of view.choices) {
    // The sentence says the value in its words: the chooser switches among its wordings.
    const chooser = control('editor-option editor-option--flip', `chip:${field}`);
    write(chooser, slotNoun(words, field, null));
    setTip(chooser, words.choiceTip);
    chooser.addEventListener('click', () => actions.slot(view, field, chooser, null, false));
    text.append(' ', chooser);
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
  const { family } = deps;
  if (family !== undefined && view.family !== undefined) {
    const chooser = control('editor-option editor-option--flip', FAMILY_CONTROL);
    write(chooser, words.families[view.family]);
    setTip(chooser, words.familyTip);
    chooser.addEventListener('click', () => family(view, chooser));
    text.append(' ', chooser);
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
  if (view.toggles.length > 0 || view.marks.length > 0) body.append(drawMeta(view, control, actions));
  const names = element('small', 'editor-rule__op');
  write(names, view.names.join(' + '));
  body.append(names);

  const tools = element('span', 'editor-rule__tools');
  const { duplicate } = deps;
  if (duplicate !== undefined) {
    const refused = duplicate.refused(view);
    const copy = control('editor-rule__tool', 'duplicate', SHELL_GLYPH.duplicate);
    copy.setAttribute('aria-label', duplicate.label);
    setTip(copy, refused ?? duplicate.label);
    setDisabled(copy, refused !== null);
    copy.addEventListener('click', () => {
      if (refused === null) duplicate.run(view);
    });
    tools.append(copy);
  }
  const remove = control('editor-rule__tool editor-rule__tool--remove', 'remove', GLYPH.close);
  remove.setAttribute('aria-label', words.removeLine);
  setTip(remove, words.removeLine);
  remove.addEventListener('click', () => actions.remove(view));
  tools.append(remove);
  const start = element('span', 'editor-rule__start');
  const fixed = deps.handle.fixed?.(view) === true;
  // A line that does not move keeps the grip's room, so the numbers stand in one column.
  start.append(
    fixed ? element('span', `${GRIP_CLASS} ${GRIP_CLASS}--none`) : drawGrip(deps.handle.label),
    count,
  );
  item.append(start, body, tools);
  const controls = [...item.querySelectorAll<HTMLElement>('[data-focus]')];
  // The grip is for the pointer: each control of a line that moves names the keys that move it.
  if (!fixed) for (const each of controls) each.setAttribute('aria-keyshortcuts', MOVE_SHORTCUTS);
  return { view, item, controls };
}

/** The grip a line is dragged by: for the pointer alone, as the keyboard moves the line with Alt. */
function drawGrip(label: string): HTMLElement {
  const grip = element('span', GRIP_CLASS, SHELL_GLYPH.grip);
  grip.draggable = true;
  setTip(grip, label);
  return grip;
}

const MARK_CLASS = 'editor-rule__mark';
/** A mark that only says its fact, which a reader of the screen hears as a note. */
function markNote(tip: string): HTMLElement {
  const note = element('span', MARK_CLASS);
  note.setAttribute('role', 'note');
  note.setAttribute('aria-label', tip);
  return note;
}
function markButton(mark: HTMLButtonElement, go: (from: HTMLButtonElement) => void): HTMLButtonElement {
  mark.addEventListener('click', () => go(mark));
  return mark;
}

/** The line under a line's sentence: its options, each an icon that names itself while on, then its
 *  marks at the end. */
function drawMeta(
  view: LineView,
  control: (className: string, name: string, html?: string) => HTMLButtonElement,
  actions: LineActions,
): HTMLElement {
  const meta = element('div', 'editor-rule__meta');
  for (const { field, glyph, label, tip, on } of view.toggles) {
    const toggle = control('editor-rule__toggle', `flip:${field}`, glyph);
    if (on) {
      const name = element('span', '');
      write(name, label);
      toggle.append(name);
    }
    toggle.setAttribute('aria-label', label);
    setAttribute(toggle, 'aria-pressed', String(on));
    setTip(toggle, tip);
    toggle.addEventListener('click', () => actions.flip(view, field));
    meta.append(toggle);
  }
  for (const { key, text, glyph, tip, tone, go } of view.marks) {
    const mark = go === undefined ? markNote(tip) : markButton(control(MARK_CLASS, `mark:${key}`), go);
    mark.dataset.tone = tone;
    if (text !== '') {
      const said = element('span', '');
      write(said, text);
      mark.append(said);
    }
    if (glyph !== undefined) mark.insertAdjacentHTML('beforeend', glyph);
    setTip(mark, tip);
    meta.append(mark);
  }
  return meta;
}

/** Everything a drawn line shows: a line with the same signature is drawn as it was. */
function lineSignature(view: LineView, place: LinePlace, deps: LineDeps): string {
  const seats = slotFields(view.sentence).map((field) => {
    const seat = view.seat(field);
    return seat === undefined ? null : (deps.seatChip(seat)?.fill ?? null);
  });
  const { list, index, sentence, names, pause, follows, shortcut, flips, unshown, family, leads, toggles } =
    view;
  const marks = view.marks.map(({ go, ...shown }) => [shown, go !== undefined]);
  // A group's first member placed or its last removed brings or takes the button beside its slot.
  const shows = slotFields(view.sentence).map((field) => (deps.showOnMap?.at(view, field) ?? null) !== null);
  const copy = deps.duplicate?.refused(view) ?? null;
  const fixed = deps.handle.fixed?.(view) ?? false;
  return JSON.stringify([
    list,
    index,
    place,
    sentence,
    names,
    pause,
    follows,
    shortcut,
    flips,
    unshown,
    family,
    leads,
    toggles,
    marks,
    seats,
    shows,
    copy,
    fixed,
  ]);
}

/** With Alt, the keys that move a line one place. */
const MOVE_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };

export interface LineListView {
  readonly element: HTMLOListElement;
  /** Show `views`, keeping the item of each line drawn as it was. */
  update(views: readonly LineView[]): void;
}

/**
 * The lines of „Warunki” or „Skutki” as one tab stop ({@link rovingGrid}). An update redraws only the
 * changed lines, so a press begun on another lands. Delete removes a line, Alt with up or down moves it.
 */
export function createLineList(deps: LineDeps): LineListView {
  const list = element('ol', 'editor-rule__lines');
  let drawn: ReadonlyMap<string, DrawnLine> = new Map();
  let order: readonly DrawnLine[] = [];
  const grid = rovingGrid(list, () => order.map((line) => line.controls));
  const lineOf = (target: EventTarget | null): DrawnLine | undefined => {
    const item = target instanceof Element ? target.closest('li') : null;
    return order.find((each) => each.item === item);
  };
  list.addEventListener('keydown', (event) => {
    const line = lineOf(event.target);
    if (line === undefined) return;
    if (event.key === DELETE_KEY) {
      event.preventDefault();
      deps.actions.remove(line.view);
      return;
    }
    const by = event.altKey && !event.ctrlKey && !event.metaKey ? MOVE_KEYS[event.key] : undefined;
    if (by === undefined) return;
    event.preventDefault();
    // The arrows alone walk the lines: this press moved one.
    event.stopPropagation();
    const at = order.indexOf(line);
    if (order[at + by] === undefined || deps.handle.fixed?.(line.view) === true) return;
    const { list: name, index } = line.view;
    const held = event.target instanceof HTMLElement ? event.target.dataset.focus : undefined;
    const control = held?.slice(lineKey(name, index, '').length);
    const moved = deps.actions.move(line.view, by);
    if (control === undefined || moved === null) return;
    list.querySelector<HTMLElement>(`[data-focus="${CSS.escape(lineKey(name, moved, control))}"]`)?.focus();
  });
  const { handle } = deps;
  followLineDrag(list, {
    items: () => order.map((line) => line.item),
    fits(from, to) {
      const line = order[from];
      return (
        line !== undefined && handle.fixed?.(line.view) !== true && (handle.fits?.(line.view, to) ?? true)
      );
    },
    drop(from, to) {
      const line = order[from];
      if (line !== undefined) handle.drop(line.view, to);
    },
    carry: (from) => handle.carry?.(from === null ? null : (order[from]?.view ?? null)),
  });
  return {
    element: list,
    update(views) {
      const next = new Map<string, DrawnLine>();
      order = views.map((view, at) => {
        const place = { number: at + 1 };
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
