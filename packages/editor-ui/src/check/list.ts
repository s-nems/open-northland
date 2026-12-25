import {
  type ProblemRow,
  type ProblemSection,
  type ProblemStage,
  problemRowKey,
} from '@open-northland/editor/check';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { noteLine } from '../controls/note.js';
import { type EditorMessages, editorText } from '../i18n/index.js';
import { isToolPanel } from '../shell/frame/panels.js';
import { showOnMapButton } from '../shell/map/show-on-map.js';
import { BLOCKING_SIGN, type MarkState, paintMark } from '../shell/marks.js';

/** The most links an unfolded row shows; the walk steps through the rest. An editor design value. */
const SHOWN_LINKS = 100;
/** The list's sections, top to bottom, each row's mark beside its sentence. */
const SECTIONS: readonly ProblemSection[] = ['blocks', 'warning', 'todo', 'intended'];
const ROW_MARK: Readonly<Record<ProblemSection, MarkState>> = {
  blocks: 'blocking',
  warning: 'warnings',
  todo: 'empty',
  intended: 'started',
};

/** A row with its place in the list, which the events name. */
interface IndexedRow {
  readonly row: ProblemRow;
  readonly index: number;
}

/** A control of a row, named so the keyboard finds it again after the list is drawn anew. */
type RowControl = 'first' | 'main' | 'show' | 'intended' | 'fold' | `link${number}`;

export interface ProblemListEvents {
  /** A row's sentence. */
  readonly sentence: (row: ProblemRow) => string;
  /** A click on a row itself. */
  readonly mark: (index: number) => void;
  /** A row's fix button, or a folded row's link to one of its findings. */
  readonly fix: (index: number, finding: number) => void;
  /** Whether a row of one finding has a place on the map the view draws. */
  readonly placed: (row: ProblemRow) => boolean;
  /** „Pokaż na mapie” of a row: the view moves to its place, the walk stays where it was. */
  readonly show: (index: number) => void;
  readonly setIntended: (index: number, intended: boolean) => void;
  readonly step: (direction: 1 | -1) => void;
}

/** What the walk tells the list besides its rows. */
export interface ListState {
  /** What the list says before its rows: that the game's stages did not run, or listed fewer
   *  findings than they found. */
  readonly notes: readonly string[];
  /** The row the walk stands on and its finding, when it has one. */
  readonly current: { readonly index: number; readonly finding: number | null } | null;
  /** The stepper's reading: „3 z 8”, „8 na liście”, „brak problemów”. */
  readonly position: string;
  /** Whether anything is left to walk. */
  readonly walkable: boolean;
}

/**
 * The Check stage's list: a stepper over it, then one section per kind of row.
 * A row shows its mark, its sentence, its stage and the button named after its fix; a warning offers
 * „Tak ma być”. A row folding equal findings unfolds into a link to each one's fix, and opens itself
 * while the walk stands on it.
 */
export interface ProblemList {
  readonly element: HTMLElement;
  show(rows: readonly ProblemRow[], state: ListState): void;
  /** Scroll the current row into view. */
  reveal(): void;
  /** Hand the keyboard to the current row's main button, else to its first one, else to the row. */
  focusCurrent(): void;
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
  let shown: { rows: readonly ProblemRow[]; state: ListState } | null = null;

  const controlId = (row: ProblemRow, name: RowControl): string => `${name}\n${problemRowKey(row)}`;
  const control = (row: ProblemRow, name: RowControl, node: HTMLButtonElement): HTMLButtonElement => {
    for (const id of [controlId(row, name), controlId(row, 'first')]) {
      if (controls.has(id)) continue;
      controls.set(id, node);
    }
    controlOf.set(node, controlId(row, name));
    return node;
  };

  /** A folded row's toggle in `actions` and its list of links, one per finding with a fix; null when
   *  no finding leads anywhere. */
  function foldView(
    row: ProblemRow,
    index: number,
    state: ListState,
    actions: HTMLElement,
  ): HTMLElement | null {
    const linked = row.findings.flatMap((finding, at) =>
      finding.fix === null ? [] : [{ fix: finding.fix, at }],
    );
    if (linked.length === 0) return null;
    const key = problemRowKey(row);
    const fold = control(row, 'fold', button('on-button'));
    const links = element('ul', 'editor-check__fold');
    for (const { fix, at } of linked.slice(0, SHOWN_LINKS)) {
      const link = control(row, `link${at}`, button('editor-check__link'));
      write(link, editorText(words, fix.label));
      if (state.current?.index === index && state.current.finding === at)
        link.setAttribute('aria-current', 'true');
      link.addEventListener('click', () => events.fix(index, at));
      const line = element('li', '');
      line.append(link);
      links.append(line);
    }
    if (linked.length > SHOWN_LINKS) {
      const more = element('li', 'editor-note');
      write(more, formatMessage(words.check.moreLinks, { count: linked.length - SHOWN_LINKS }));
      links.append(more);
    }
    const showFold = (open: boolean): void => {
      fold.setAttribute('aria-expanded', String(open));
      write(
        fold,
        open ? words.check.foldEach : formatMessage(words.check.showEach, { count: linked.length }),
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
    return links;
  }

  /** The control the keyboard goes to once `row` left its section: the next row's first button there,
   *  else the previous one's, else the moved row's own toggle in its new section. */
  function focusAfterToggle(row: ProblemRow, rows: readonly ProblemRow[], moved: ProblemSection): string {
    const section = rows.filter((other) => other.section === row.section);
    const at = section.indexOf(row);
    const neighbour = section[at + 1] ?? section[at - 1];
    return neighbour === undefined
      ? controlId({ ...row, section: moved }, 'intended')
      : controlId(neighbour, 'first');
  }

  function rowView({ row, index }: IndexedRow, rows: readonly ProblemRow[], state: ListState): HTMLLIElement {
    const item = element('li', 'editor-check__row');
    item.dataset.section = row.section;
    item.dataset.stage = row.stage;
    if (state.current?.index === index) item.setAttribute('aria-current', 'true');
    const folded = row.findings.length > 1;
    const mark = element('span', 'editor-mark');
    paintMark(mark, ROW_MARK[row.section], row.section === 'blocks' ? BLOCKING_SIGN : '');
    const text = element('p', 'editor-check__text');
    const sentence = element('span', '');
    write(sentence, events.sentence(row));
    const stage = element('small', '');
    const stageName = (name: ProblemStage): string =>
      isToolPanel(name) ? words[name].title : words[name].name;
    write(stage, formatMessage(words.check.stage, { stage: stageName(row.stage) }));
    text.append(sentence, stage);
    const actions = element('div', 'editor-check__actions');
    item.append(mark, text, actions);
    const fix = row.findings[0]?.fix ?? null;
    if (folded) {
      const links = foldView(row, index, state, actions);
      if (links !== null) item.append(links);
    } else if (fix !== null) {
      const main = control(row, 'main', button('on-button on-button--primary', GLYPH.arrow));
      main.prepend(editorText(words, fix.label));
      main.addEventListener('click', () => events.fix(index, 0));
      actions.append(main);
    }
    // Before the fix, which stays the row's first control for the keyboard.
    if (!folded && events.placed(row))
      actions.prepend(
        control(
          row,
          'show',
          showOnMapButton(words.shell, () => events.show(index)),
        ),
      );
    if (row.section === 'warning' || row.section === 'intended') {
      const marking = row.section === 'warning';
      const toggle = control(row, 'intended', button('on-button'));
      const label = marking
        ? folded
          ? words.check.intendedAll
          : words.check.intended
        : folded
          ? words.check.unmarkAll
          : words.check.unmark;
      write(toggle, label);
      if (marking) setTip(toggle, folded ? words.check.intendedAllTip : words.check.intendedTip);
      toggle.addEventListener('click', () => {
        focusNext = focusAfterToggle(row, rows, marking ? 'intended' : 'warning');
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

  /** A section's heading with its count, what its rows mean, and its rows. */
  function sectionView(
    section: ProblemSection,
    own: readonly IndexedRow[],
    rows: readonly ProblemRow[],
    state: ListState,
  ): HTMLElement[] {
    const { title, note } = words.check.sections[section];
    const heading = element('h3', 'on-section');
    heading.setAttribute('aria-label', formatMessage(words.check.sectionLabel, { title, count: own.length }));
    const name = element('span', 'editor-check__title');
    write(name, title);
    const count = element('span', 'editor-check__count');
    write(count, String(own.length));
    heading.append(name, count);
    const explain = noteLine(note);
    const list = element('ul', 'editor-check__list');
    list.dataset.section = section;
    for (const indexed of own) list.append(rowView(indexed, rows, state));
    return [heading, explain, list];
  }

  function draw(rows: readonly ProblemRow[], state: ListState): void {
    const focused = document.activeElement;
    const restore =
      focusNext ?? (focused !== null && body.contains(focused) ? controlOf.get(focused) : undefined);
    focusNext = null;
    controls = new Map();
    controlOf = new WeakMap();
    setDisabled(previous, !state.walkable);
    setDisabled(next, !state.walkable);
    write(position, state.position);
    const current = rows[state.current?.index ?? -1];
    if (current !== undefined && current.findings.length > 1) unfolded.add(problemRowKey(current));
    const indexed = rows.map((row, index): IndexedRow => ({ row, index }));
    const clear: HTMLElement[] = state.notes.map((note) => {
      const line = element('p', 'editor-note editor-check__health');
      write(line, note);
      return line;
    });
    if (!state.walkable) {
      const line = element('p', 'editor-check__clear', GLYPH.check);
      line.append(words.check.clear);
      clear.push(line);
    }
    // Drawn anew, the list keeps where the author scrolled it to.
    const scrolled = body.scrollTop;
    body.replaceChildren(
      ...clear,
      ...SECTIONS.flatMap((section) => {
        const own = indexed.filter(({ row }) => row.section === section);
        return own.length === 0 ? [] : sectionView(section, own, rows, state);
      }),
    );
    body.scrollTop = scrolled;
    if (restore !== undefined) controls.get(restore)?.focus({ preventScroll: true });
  }

  const sameState = (a: ListState, b: ListState): boolean =>
    a.notes.join('\n') === b.notes.join('\n') &&
    a.position === b.position &&
    a.walkable === b.walkable &&
    a.current?.index === b.current?.index &&
    a.current?.finding === b.current?.finding;

  const currentRow = (): Element | null => body.querySelector('.editor-check__row[aria-current="true"]');
  const reveal = (): void => currentRow()?.scrollIntoView({ block: 'nearest' });
  return {
    element: root,
    show(rows, state) {
      if (shown !== null && shown.rows === rows && sameState(shown.state, state)) return;
      shown = { rows, state };
      draw(rows, state);
    },
    reveal,
    focusCurrent() {
      const row = currentRow();
      if (!(row instanceof HTMLElement)) return;
      const main = row.querySelector<HTMLButtonElement>('.on-button--primary') ?? row.querySelector('button');
      if (main !== null) {
        main.focus();
        return;
      }
      // A row with no button holds the keyboard itself, so its sentence is read out.
      row.tabIndex = -1;
      row.focus();
    },
  };
}
