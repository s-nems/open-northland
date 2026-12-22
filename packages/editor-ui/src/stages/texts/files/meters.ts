import { formatMessage } from '@open-northland/i18n';
import { element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { FilesTabView } from './tab.js';
import { budgetSize, type FileWordsContext } from './words.js';

/** From this share of the cap the budget bar warns, an editor design value. */
const BUDGET_WARN_SHARE = 0.85;
const PERCENT = 100;

/** One bar of „Pliki” with its line above and, where it has one, its note below. */
interface MeterView {
  /** How full the bar is, 1 at its limit. */
  readonly share: number;
  readonly line: string;
  readonly tip: string;
  readonly label: string;
  readonly note: string | null;
}

/** A bar that fills plain, striped gold from `BUDGET_WARN_SHARE` and striped red at its limit. */
function createMeter(meter: 'files' | 'films' | 'room'): {
  readonly root: HTMLElement;
  show(view: MeterView): void;
} {
  const root = element('div', 'editor-files__budget');
  root.dataset.meter = meter;
  const line = element('p', 'editor-files__budgetline');
  const bar = element('div', 'editor-files__bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(PERCENT));
  const fill = element('i', '');
  bar.append(fill);
  const note = element('p', 'editor-note');
  root.append(line, bar, note);
  return {
    root,
    show(view) {
      write(line, view.line);
      setTip(root, view.tip);
      root.dataset.state = view.share >= 1 ? 'full' : view.share >= BUDGET_WARN_SHARE ? 'near' : 'ok';
      const shown = Math.min(1, view.share);
      fill.style.width = `${shown * PERCENT}%`;
      setAttribute(bar, 'aria-valuenow', String(Math.round(shown * PERCENT)));
      setAttribute(bar, 'aria-label', view.label);
      setHidden(note, view.note === null);
      write(note, view.note ?? '');
    },
  };
}

/** The bars over the files: what they take of the map's budget, what its films take of theirs, hidden
 *  while there are none, and what a room sends a joining player. */
export interface Meters {
  readonly elements: readonly HTMLElement[];
  show(view: Pick<FilesTabView, 'budget' | 'films' | 'room'>): void;
  showRoom(room: FilesTabView['room']): void;
}

export function createMeters(context: () => FileWordsContext): Meters {
  const budget = createMeter('files');
  const filmBudget = createMeter('films');
  const room = createMeter('room');
  const size = (bytes: number): string => budgetSize(bytes, context());

  function showRoom(view: FilesTabView['room']): void {
    const { words } = context();
    const sent = view.size;
    const share = sent.kind === 'measured' ? sent.bytes / view.maxBytes : 0;
    const warnings = [
      ...(share > 1 ? [words.roomNote] : []),
      ...(view.missing === null ? [] : [formatMessage(words.roomMissing, { name: view.missing })]),
      ...(view.behind.length === 0
        ? []
        : [formatMessage(words.films.roomBehind, { names: view.behind.join(context().listJoiner) })]),
    ];
    room.show({
      share,
      line:
        sent.kind === 'measured'
          ? formatMessage(words.room, { used: size(sent.bytes), max: size(view.maxBytes) })
          : sent.kind === 'failed'
            ? words.roomFailed
            : words.roomMeasuring,
      tip: words.roomNote,
      label: words.roomLabel,
      note: warnings.length === 0 ? null : warnings.join(' '),
    });
  }

  return {
    elements: [budget.root, filmBudget.root, room.root],
    showRoom,
    show(view) {
      const { words } = context();
      budget.show({
        share: view.budget.bytes / view.budget.maxBytes,
        line: formatMessage(words.budget, { used: size(view.budget.bytes), max: size(view.budget.maxBytes) }),
        tip: words.budgetTip,
        label: words.budgetLabel,
        note: formatMessage(words.count, { count: view.budget.count, max: view.budget.maxCount }),
      });
      const { films } = view;
      setHidden(filmBudget.root, films === null);
      if (films !== null)
        filmBudget.show({
          share: films.bytes / films.maxBytes,
          line: formatMessage(words.films.budget, { used: size(films.bytes), max: size(films.maxBytes) }),
          tip: words.films.budgetTip,
          label: words.films.budgetLabel,
          note: null,
        });
      showRoom(view.room);
    },
  };
}
