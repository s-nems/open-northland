import { type ProblemRow, type ProblemSection, problemRowKey } from '@open-northland/editor/check';
import { GLYPH } from '../../../hud/dom/icons.js';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../hud/dom/parts/dom.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { BLOCKING_SIGN, type MarkState, type Problems, paintMark } from '../shell/marks.js';

/** The list's sections in UI.md "Sprawdzenie" order, each row's mark beside its sentence. */
const SECTIONS: readonly ProblemSection[] = ['blocks', 'warning', 'todo', 'intended'];
const ROW_MARK: Readonly<Record<ProblemSection, MarkState>> = {
  blocks: 'blocking',
  warning: 'warnings',
  todo: 'empty',
  intended: 'started',
};

/** A row with its place in the list, which the stepper counts and the events name. */
interface IndexedRow {
  readonly row: ProblemRow;
  readonly index: number;
}

/** A control of a row, named so the keyboard finds it again after the list is drawn anew. */
type RowControl = 'fix' | 'intended' | 'fold' | `link${number}`;

export interface ProblemListEvents {
  /** A click on a row itself. */
  readonly mark: (index: number) => void;
  /** A row's fix button, or a folded row's link to one of its findings. */
  readonly fix: (index: number, finding: number) => void;
  readonly setIntended: (index: number, intended: boolean) => void;
  readonly step: (direction: 1 | -1) => void;
}

/**
 * The Check stage's list (UI.md "Sprawdzenie"): a stepper over it, then one section per kind of row.
 * A row shows its mark, its sentence, its stage and the button named after its fix; a warning offers
 * „Tak ma być”. Equal findings folded into one row count in its mark and unfold into a link each.
 */
export interface ProblemList {
  readonly element: HTMLElement;
  /** Draw `rows` with the row at `marked` current; null while no check runs on the map. */
  show(rows: Problems, marked: number | null): void;
  /** Scroll the current row into view. */
  reveal(): void;
}

export function createProblemList(words: EditorMessages, events: ProblemListEvents): ProblemList {
  const root = element('div', 'editor-check');
  const stepper = element('div', 'editor-check__stepper');
  const previous = button('on-button');
  write(previous, words.check.previous);
  setTip(previous, words.check.previousTip);
  const position = element('span', 'editor-check__position');
  position.setAttribute('aria-live', 'polite');
  const next = button('on-button');
  write(next, words.check.next);
  setTip(next, words.check.nextTip);
  for (const [control, direction] of [
    [previous, -1],
    [next, 1],
  ] as const) {
    control.addEventListener('click', () => {
      if (!isDisabled(control)) events.step(direction);
    });
  }
  stepper.append(previous, position, next);
  const body = element('div', 'editor-stage__body editor-check__body');
  root.append(stepper, body);

  /** Row keys whose folded findings show as links; kept for the session. */
  const unfolded = new Set<string>();
  let controls = new Map<string, HTMLButtonElement>();
  let controlOf = new WeakMap<Element, string>();
  /** Where the keyboard goes after the next drawing, once a toggle moved its row to another section. */
  let focusNext: string | null = null;
  let shown: { rows: Problems; marked: number | null } | null = null;

  const control = (id: string, node: HTMLButtonElement): HTMLButtonElement => {
    controls.set(id, node);
    controlOf.set(node, id);
    return node;
  };
  const controlId = (row: ProblemRow, name: RowControl): string => `${name}\n${problemRowKey(row)}`;

  function rowView(row: ProblemRow, index: number, current: boolean): HTMLLIElement {
    const item = element('li', 'editor-check__row');
    item.dataset.section = row.section;
    item.dataset.stage = row.stage;
    if (current) item.setAttribute('aria-current', 'true');
    const folded = row.findings.length > 1;
    const mark = element('span', 'editor-mark');
    const count = row.section === 'blocks' ? BLOCKING_SIGN : folded ? String(row.findings.length) : '';
    paintMark(mark, ROW_MARK[row.section], count);
    const text = element('p', 'editor-check__text');
    const sentence = element('span', '');
    write(sentence, editorText(words, row.message));
    const stage = element('small', '');
    write(stage, formatMessage(words.check.stage, { stage: words[row.stage].name }));
    text.append(sentence, stage);
    const actions = element('div', 'editor-check__actions');
    item.append(mark, text, actions);
    const first = row.findings[0];
    if (folded) {
      const key = problemRowKey(row);
      const fold = control(controlId(row, 'fold'), button('on-button'));
      const links = element('ul', 'editor-check__fold');
      row.findings.forEach((finding, at) => {
        const link = control(controlId(row, `link${at}`), button('editor-check__link'));
        write(link, editorText(words, finding.fix));
        link.addEventListener('click', () => events.fix(index, at));
        const line = element('li', '');
        line.append(link);
        links.append(line);
      });
      const showFold = (open: boolean): void => {
        fold.setAttribute('aria-expanded', String(open));
        write(
          fold,
          open ? words.check.foldEach : formatMessage(words.check.showEach, { count: row.findings.length }),
        );
        setHidden(links, !open);
      };
      fold.addEventListener('click', () => {
        const open = !unfolded.has(key);
        if (open) unfolded.add(key);
        else unfolded.delete(key);
        showFold(open);
      });
      showFold(unfolded.has(key));
      actions.append(fold);
      item.append(links);
    } else if (first !== undefined) {
      const fix = control(controlId(row, 'fix'), button('on-button on-button--primary', GLYPH.arrow));
      fix.prepend(editorText(words, first.fix));
      fix.addEventListener('click', () => events.fix(index, 0));
      actions.append(fix);
    }
    if (row.section === 'warning' || row.section === 'intended') {
      const marking = row.section === 'warning';
      const toggle = control(controlId(row, 'intended'), button('on-button'));
      write(toggle, marking ? (folded ? words.check.intendedAll : words.check.intended) : words.check.unmark);
      if (marking) setTip(toggle, folded ? words.check.intendedAllTip : words.check.intendedTip);
      toggle.addEventListener('click', () => {
        focusNext = controlId({ ...row, section: marking ? 'intended' : 'warning' }, 'intended');
        events.setIntended(index, marking);
      });
      actions.append(toggle);
    }
    // A click on the row itself, not on one of its controls.
    item.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('button') !== null) return;
      events.mark(index);
    });
    return item;
  }

  /** A section's heading with its count, what its rows mean, and the rows with their list indexes. */
  function sectionView(
    section: ProblemSection,
    rows: readonly IndexedRow[],
    marked: number | null,
  ): HTMLElement[] {
    const { title, note } = words.check.sections[section];
    const heading = element('h3', 'on-section');
    const name = element('span', '');
    write(name, title);
    const count = element('span', 'editor-check__count');
    write(count, String(rows.length));
    heading.append(name, count);
    const explain = element('p', 'editor-note');
    write(explain, note);
    const list = element('ul', 'editor-check__list');
    list.dataset.section = section;
    for (const { row, index } of rows) list.append(rowView(row, index, index === marked));
    return [heading, explain, list];
  }

  function draw(rows: Problems, marked: number | null): void {
    const focused = document.activeElement;
    const restore =
      focusNext ?? (focused !== null && body.contains(focused) ? controlOf.get(focused) : undefined);
    focusNext = null;
    controls = new Map();
    controlOf = new WeakMap();
    setHidden(stepper, rows === null);
    const empty = rows === null || rows.length === 0;
    setDisabled(previous, empty);
    setDisabled(next, empty);
    write(
      position,
      empty
        ? words.check.none
        : marked === null
          ? formatMessage(words.check.listed, { count: rows.length })
          : formatMessage(words.check.at, { at: marked + 1, count: rows.length }),
    );
    if (rows === null) {
      const card = element('div', 'editor-stage__note');
      const title = element('p', 'editor-stage__note-title');
      write(title, words.shell.notBuiltTitle);
      const text = element('p', '');
      write(text, words.check.notRunning);
      card.append(title, text);
      body.replaceChildren(card);
      return;
    }
    if (rows.length === 0) {
      const clear = element('p', 'editor-check__clear', GLYPH.check);
      clear.append(words.check.clear);
      body.replaceChildren(clear);
      return;
    }
    const indexed = rows.map((row, index): IndexedRow => ({ row, index }));
    body.replaceChildren(
      ...SECTIONS.flatMap((section) => {
        const own = indexed.filter(({ row }) => row.section === section);
        return own.length === 0 ? [] : sectionView(section, own, marked);
      }),
    );
    if (restore !== undefined) controls.get(restore)?.focus();
  }

  return {
    element: root,
    show(rows, marked) {
      if (shown !== null && shown.rows === rows && shown.marked === marked) return;
      shown = { rows, marked };
      draw(rows, marked);
    },
    reveal() {
      body.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
