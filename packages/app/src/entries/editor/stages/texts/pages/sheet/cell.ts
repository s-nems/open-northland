import { FLOURISH } from '../../../../../../hud/dom/mission-book/markup.js';
import { signatureLine, spokenLine } from '../../../../../../hud/dom/mission-book/page-segments.js';
import { element, setAttribute, setHidden, setTip, write } from '../../../../../../hud/dom/parts/dom.js';
import { type Caret, caretOf, placeCaret } from './caret.js';
import { type RowLook, readSheet } from './reading.js';

/** How a cell holds its words: as typed, as a speaker's name over the words spoken, or as the words
 *  of the author's signature. An editor page stores the words as typed and the speaker's name as a
 *  text of its own; a converted page stores a signature between tildes and the name before the words. */
export type CellMode = 'plain' | 'speech' | 'signature';

/** A part of a cell the caret stands in. */
export type CellPart = 'who' | 'text';

export interface SheetCellView {
  /** The words the map stores. */
  readonly text: string;
  /** How the book sets the row on the base sheet. */
  readonly look: RowLook;
  /** What the empty cell says, and an empty speaker's name. */
  readonly placeholder: string;
  readonly whoPlaceholder: string;
  /** How a screen reader names the cell: its style, and its language on the second sheet. */
  readonly label: string;
  readonly whoLabel: string;
  /** The translation may lag behind the base text: what its mark says. */
  readonly stale: { readonly text: string; readonly tip: string } | null;
  /** What the book prints in place of the words while the caret is elsewhere, as a title typed in
   *  capitals or a quote without its marks; null where it prints them as typed. */
  readonly face: string | null;
  /** The cell reads its own words to find a speaker or a signature, as a translation does. */
  readonly own: boolean;
  /** How an editor page states the row, and the speaker's name it holds there; null on a converted
   *  page, whose words tell the book how it sets them. */
  readonly stated: { readonly mode: CellMode; readonly who: string } | null;
}

export interface SheetCell {
  readonly element: HTMLElement;
  /** The words' field, and the speaker's of a spoken line. */
  readonly field: HTMLElement;
  readonly who: HTMLElement;
  /** Show the stored words; a cell that holds the keyboard and typing keeps its typing. */
  show(view: SheetCellView): void;
  /** Set the cell as the book sets its row now, its words left as they are. */
  dress(look: RowLook): void;
  /** Hold the words as `mode` does from now on. */
  be(mode: CellMode): void;
  readonly mode: CellMode;
  /** The words as the page stores them, and `words` in the field's place as it would store them,
   *  held as `as` where the cell is asked for another mode than its own. */
  value(): string;
  storedAs(words: string, as?: CellMode): string;
  /** The words of the field as they read now. */
  words(): string;
  /** Whether the cell holds typing the map does not. */
  typed(): boolean;
  /** The speaker's name typed since the map's, of a spoken line an editor page states, taken as the
   *  map's; null where none was typed. */
  takeWho(): string | null;
  /** Take the words it holds as the map's. */
  settle(): void;
  /** Put the map's words back. */
  revert(): void;
  focus(at: number | 'end', part?: CellPart): void;
  /** The part the caret stands in and where; null while it stands elsewhere. */
  caret(): { readonly part: CellPart; readonly caret: Caret } | null;
}

/** A field without words holds no node, so its placeholder shows. */
function tidy(field: HTMLElement): void {
  const text = field.textContent ?? '';
  if ((text === '' || text === '\n') && field.childNodes.length > 0) field.replaceChildren();
}

const textOf = (field: HTMLElement): string => (field.textContent ?? '').replace(/\n$/u, '');

function editable(tag: 'p' | 'b', className: string): HTMLElement {
  const field = element(tag, className);
  field.setAttribute('contenteditable', 'plaintext-only');
  field.setAttribute('role', 'textbox');
  field.spellcheck = false;
  field.tabIndex = 0;
  field.addEventListener('input', () => tidy(field));
  return field;
}

/** The book's classes for a row's words. */
function classesOf(look: RowLook): string {
  switch (look.kind) {
    case 'title':
      return 'on-book__title';
    case 'heading':
      return look.solemn ? 'on-book__sub on-book__sub--red' : 'on-book__sub';
    case 'signature':
      return 'on-book__sign';
    case 'para': {
      const classes = ['on-book__p'];
      if (look.initial) classes.push('on-book__p--first');
      if (look.align === 'center' || look.align === 'right') classes.push(`on-book__p--${look.align}`);
      if (look.tone !== null) classes.push(`on-book__p--${look.tone}`);
      if (look.link) classes.push('editor-sheet__link');
      return classes.join(' ');
    }
    default:
      return 'on-book__p';
  }
}

/** The mode a look asks of its cell. */
export function modeOf(look: RowLook): CellMode {
  if (look.kind === 'signature') return 'signature';
  return look.kind === 'speech' && look.speaker !== null ? 'speech' : 'plain';
}

/** `text` as a line of its own reads in the book: a translation's own speaker or signature. */
function ownLook(text: string): RowLook {
  const [look] = readSheet([{ gap: 0, block: { kind: 'text', style: 'body', text } }]).looks;
  return look ?? { kind: 'none' };
}

/**
 * One paragraph of a sheet, typed straight into: a field set in the book's own classes, over it the
 * speaker's name for a spoken line. On a converted page a signature shows without its tildes and a
 * spoken line without its „Name:”; {@link SheetCell.value} puts both back.
 */
export function createSheetCell(): SheetCell {
  const root = element('div', 'editor-sheet__cell');
  const who = editable('b', 'on-book__who editor-sheet__field editor-sheet__who');
  const field = editable('p', 'editor-sheet__field');
  setAttribute(field, 'aria-multiline', 'true');
  const flourish = element('span', 'editor-sheet__flourish');
  flourish.innerHTML = FLOURISH;
  const stale = element('span', 'editor-sheet__stale');
  root.append(who, field, flourish, stale);
  setHidden(who, true);
  setHidden(flourish, true);
  setHidden(stale, true);

  let mode: CellMode = 'plain';
  /** The page states the mode, so the words are stored as typed. */
  let stated = false;
  /** The author set the mode, and the words the map held when the cell last showed. */
  let forced = false;
  let shownText = '';
  /** The parts as the map's words last filled them. */
  let stored = { who: '', text: '' };
  /** What the book prints in place of the stored words, and whether the field shows that now. */
  let face: string | null = null;
  let faced = false;
  /** The words of the field as the author typed them. */
  const fieldText = (): string => (faced ? stored.text : textOf(field));
  const fill = (): void => {
    faced = face !== null && !root.contains(document.activeElement);
    const shown = faced && face !== null ? face : stored.text;
    if (textOf(who) !== stored.who) who.textContent = stored.who;
    if (textOf(field) !== shown) field.textContent = shown;
    tidy(who);
    tidy(field);
  };
  const typed = (): boolean => fieldText() !== stored.text || textOf(who) !== stored.who;
  // The caret brings the typed words back; leaving them untouched shows the book's again.
  root.addEventListener('focusin', () => {
    if (faced) fill();
  });
  root.addEventListener('focusout', (event) => {
    if (
      face === null ||
      typed() ||
      (event.relatedTarget instanceof Node && root.contains(event.relatedTarget))
    )
      return;
    faced = true;
    field.textContent = face;
  });
  const dress = (look: RowLook): void => {
    const face = look.kind === 'speech' && look.speaker === null;
    root.className = `editor-sheet__cell${look.kind === 'speech' || mode === 'speech' ? ` on-book__speech${face ? ' on-book__speech--face' : ''}` : ''}`;
    field.className = `editor-sheet__field ${mode === 'signature' ? 'on-book__sign' : classesOf(look)}`;
    setHidden(who, mode !== 'speech');
    setHidden(flourish, look.kind !== 'title');
  };

  /** `words` in the field as the page stores them: on a converted page a signature between its
   *  tildes, a spoken line after its speaker. */
  const storedAs = (words: string, as: CellMode = mode): string => {
    const text = words.trim();
    if (stated) return text;
    if (as === 'signature') return ownLook(text).kind === 'signature' ? text : signatureLine(text);
    const name = textOf(who).trim();
    return as === 'speech' && name !== '' && text !== '' ? spokenLine(name, text) : text;
  };

  return {
    element: root,
    field,
    who,
    show(view) {
      const read = view.own ? ownLook(view.text) : view.look;
      stated = view.stated !== null;
      const next = view.stated?.mode ?? modeOf(view.look);
      const parts =
        view.stated !== null
          ? { who: view.stated.mode === 'speech' ? view.stated.who : '', text: view.text }
          : next === 'speech'
            ? read.kind === 'speech' && read.speaker !== null
              ? { who: read.speaker, text: read.text }
              : { who: '', text: view.text }
            : next === 'signature' && read.kind === 'signature'
              ? { who: '', text: read.text }
              : { who: '', text: view.text };
      const focused = root.contains(document.activeElement);
      const holds = focused && typed();
      stored = parts;
      face = view.face !== null && view.face !== parts.text ? view.face : null;
      // A cell the author turned into a spoken line or a signature keeps that while the caret is in
      // it and the map's words stay: an undo shows what the map holds.
      if (view.text !== shownText) forced = false;
      shownText = view.text;
      if (stated || next !== 'plain' || !(focused && forced)) mode = next;
      if (!holds) fill();
      dress(view.look);
      field.dataset.placeholder = view.placeholder;
      who.dataset.placeholder = view.whoPlaceholder;
      setAttribute(field, 'aria-label', view.label);
      setAttribute(who, 'aria-label', view.whoLabel);
      setHidden(stale, view.stale === null);
      if (view.stale !== null) {
        write(stale, view.stale.text);
        setTip(stale, view.stale.tip);
      }
    },
    dress,
    be(next) {
      mode = next;
      forced = true;
      setHidden(who, mode !== 'speech');
      root.classList.toggle('on-book__speech', mode === 'speech');
      if (mode === 'signature') field.className = 'editor-sheet__field on-book__sign';
    },
    get mode() {
      return mode;
    },
    value: () => storedAs(fieldText()),
    storedAs,
    words: fieldText,
    typed,
    takeWho() {
      const name = textOf(who);
      if (!stated || mode !== 'speech' || name === stored.who) return null;
      stored = { ...stored, who: name };
      return name.trim();
    },
    settle() {
      stored = { who: textOf(who), text: fieldText() };
    },
    revert: fill,
    focus(at, part = 'text') {
      placeCaret(part === 'who' && mode === 'speech' ? who : field, at);
    },
    caret() {
      const inWho = caretOf(who);
      if (inWho !== null) return { part: 'who', caret: inWho };
      const inText = caretOf(field);
      return inText === null ? null : { part: 'text', caret: inText };
    },
  };
}
