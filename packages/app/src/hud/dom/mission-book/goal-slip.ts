import type { UiCue } from '@open-northland/audio';
import { formatMessage, messages } from '@open-northland/i18n';
import { slipColumn } from '@open-northland/ui/layout/slip-column';
import { escapeHtml, setHidden } from '@open-northland/ui/parts/dom';
import type { MissionInfoRow } from '@open-northland/world/game/map/info-lines';
import type { MissionGoal } from '@open-northland/world/game/map/mission-brief';
import { type GoalMarks, openGoalCount, SlipReadClock, type SlipRow, slipRows } from './goal-marks.js';
import { goalMarkMarkup, goalTextMarkup } from './goal-markup.js';
import { infoRowsMarkup, infoRowsSummary } from './info-markup.js';

/** Open goals the slip lists before it points to the book. */
const SLIP_OPEN_ROWS = 4;
/** How long the open slip shows a done or new goal before it counts as read: the done goal leaves,
 *  the new one loses its tag. Real time, so a paused game reads it too. */
const SLIP_READ_MS = 30_000;

/** The mode mark's side ornament: a flame over a runic diamond, drawn in the mark's ink. */
const MODE_ORNAMENT =
  '<svg viewBox="0 0 30 16" class="on-slip__mode-ornament" aria-hidden="true"><path d="M1 8h9M20 8h9" stroke="currentColor" stroke-width="1"/><path d="M15 3l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M15 5.2c1.4 1.3 1.9 2.4 0 4.6-1.9-2.2-1.4-3.3 0-4.6z" fill="var(--mode-flame)"/><circle cx="4" cy="8" r="1" fill="currentColor"/><circle cx="26" cy="8" r="1" fill="currentColor"/></svg>';

/** The match mode's mark: in the open sheet under its heading, under the tab when folded. */
const modeMarkup = (text: string | null): string =>
  text === null
    ? ''
    : `<div class="on-slip__mode" role="note">${MODE_ORNAMENT}<span>${escapeHtml(text)}</span>${MODE_ORNAMENT}</div>`;

const FOLD =
  '<svg viewBox="0 0 20 20" class="on-book__ico on-slip__fold"><path d="M5 12.5l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export interface GoalSlipDeps {
  readonly plane: HTMLElement;
  /** The key that opens the book, shown on its button; null when unbound. */
  readonly bookKey: () => string | null;
  readonly onOpenBook: () => void;
  readonly cue: (cue: UiCue) => void;
}

/**
 * The goal slip on the map: a vellum list of the open goals under the top bar that folds up into
 * its band tab. A goal change never unfolds it; the open slip acknowledges a row it has shown for
 * `SLIP_READ_MS`.
 */
export interface GoalSlip {
  /** Show the goals as they stand; nothing changes the markup unless the list, a mark or the fold did. */
  update(
    goals: readonly MissionGoal[],
    marks: GoalMarks,
    bookOpen: boolean,
    infoRows: readonly MissionInfoRow[],
    /** The match mode marked on the slip; null for none. */
    modeMark: string | null,
  ): void;
  dispose(): void;
}

export function createGoalSlip(deps: GoalSlipDeps): GoalSlip {
  const copy = messages().hud.missionBook;
  const dock = document.createElement('div');
  dock.className = 'on-slip';
  dock.hidden = true;
  const column = slipColumn(deps.plane);
  column.element.append(dock);
  /** Folded while another slip's sheet is open in the column, or none is. */
  let folded = false;
  /** The sheet unrolls once per unfold, not on every repaint. */
  let unroll = false;
  /** Done goals the last paint showed; only a goal newly shown done is stamped. */
  let stamped = new Set<string>();
  const clock = new SlipReadClock(SLIP_READ_MS);
  let shownKey = '';
  /** What the slip was last updated with, so an unchanged frame reads nothing. */
  let seen: {
    goals: readonly MissionGoal[];
    version: number;
    bookOpen: boolean;
    bookKey: string | null;
    infoRows: readonly MissionInfoRow[];
    modeMark: string | null;
  } | null = null;

  const markup = (
    goals: readonly MissionGoal[],
    marks: GoalMarks,
    rows: readonly SlipRow[],
    more: number,
    infoRows: readonly MissionInfoRow[],
    modeMark: string | null,
  ): string => {
    const open = openGoalCount(goals);
    const summary = folded ? infoRowsSummary(infoRows) : '';
    const tab = `<button type="button" class="on-slip__tab${folded ? '' : ' on-slip__tab--open'}" data-fold aria-expanded="${!folded}" aria-label="${escapeHtml(folded ? copy.slipOpen : copy.slipFold)}">
      <span class="on-slip__label">${escapeHtml(copy.slipTab)}</span>${open > 0 ? `<span class="on-tab__count">${open}</span>` : ''}${summary}${
        folded && marks.unread
          ? `<i class="on-slip__seal" aria-label="${escapeHtml(copy.slipChanged)}"></i>`
          : ''
      }${FOLD}</button>`;
    if (folded) return tab + modeMarkup(modeMark);
    const items = rows
      .map(({ goal, mark }) => {
        const tag =
          mark === null ? '' : `<em>${escapeHtml(mark === 'new' ? copy.goalNew : copy.goalDone)}</em>`;
        const stamp = mark === 'done' && !stamped.has(goal.key) ? ' on-slip__row--stamp' : '';
        return `<li class="on-slip__row${mark === null ? '' : ` on-slip__row--${mark}`}${stamp}">${goalMarkMarkup(goal)}<span>${tag}${goalTextMarkup(goal)}</span></li>`;
      })
      .join('');
    const empty =
      rows.length === 0 && infoRows.length === 0
        ? `<li class="on-slip__row on-slip__row--empty">${escapeHtml(copy.noneOpen)}</li>`
        : '';
    const key = deps.bookKey();
    const moreText = more > 0 ? escapeHtml(formatMessage(copy.slipMore, { count: more })) : '';
    return `<aside class="on-slip__sheet${unroll ? ' on-slip__sheet--unroll' : ''}" aria-label="${escapeHtml(copy.slipLabel)}">
        <div class="on-slip__content"><div class="on-slip__heading"><span>${escapeHtml(copy.goalsKicker)}</span>${infoRows.length > 0 ? `<span>${escapeHtml(copy.progress)}</span>` : ''}</div>${modeMarkup(modeMark)}
        <ul class="on-slip__list">${items}${empty}</ul>${infoRowsMarkup(infoRows)}</div>
        <button type="button" class="on-slip__book" data-book><span>${moreText}</span><span>${escapeHtml(copy.openBook)}${
          key === null ? '' : ` <kbd class="on-key">${escapeHtml(key)}</kbd>`
        }</span></button>
      </aside>${tab}`;
  };

  let lastMarks: GoalMarks | null = null;

  const keyOf = (
    goals: readonly MissionGoal[],
    marks: GoalMarks,
    infoRows: readonly MissionInfoRow[],
    modeMark: string | null,
  ): string =>
    `${JSON.stringify(infoRows)}|${modeMark}|${folded}|${marks.version}|${deps.bookKey()}|${goals.map((g) => `${g.key}:${g.state}:${g.text}`).join('\n')}`;

  const paint = (
    goals: readonly MissionGoal[],
    marks: GoalMarks,
    bookOpen: boolean,
    infoRows: readonly MissionInfoRow[],
    modeMark: string | null,
  ): void => {
    // The open book hides the slip but keeps it present, so the column unrolls no other sheet for it.
    const empty = goals.length === 0 && infoRows.length === 0;
    column.present('goals', !empty);
    folded = column.open() !== 'goals';
    if (bookOpen || empty) {
      // Hidden, it keeps no open tab for the column's look to read; shown again, the same rows restart
      // their clock.
      if (setHidden(dock, true)) dock.replaceChildren();
      clock.clear();
      shownKey = '';
      return;
    }
    setHidden(dock, false);
    const key = keyOf(goals, marks, infoRows, modeMark);
    if (key === shownKey) return;
    shownKey = key;
    const { rows, more } = folded ? { rows: [], more: 0 } : slipRows(goals, marks, SLIP_OPEN_ROWS);
    const scrollTop = dock.querySelector('.on-slip__content')?.scrollTop ?? 0;
    const active = dock.ownerDocument.activeElement;
    const focus =
      active instanceof Element && dock.contains(active)
        ? active.closest('[data-fold]') !== null
          ? '[data-fold]'
          : active.closest('[data-book]') !== null
            ? '[data-book]'
            : null
        : null;
    dock.innerHTML = markup(goals, marks, rows, more, infoRows, modeMark);
    const content = dock.querySelector('.on-slip__content');
    if (content !== null) content.scrollTop = scrollTop;
    if (focus !== null) dock.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    unroll = false;
    stamped = new Set(rows.filter(({ mark }) => mark === 'done').map(({ goal }) => goal.key));
    clock.shown(
      rows.filter(({ mark }) => mark !== null).map(({ goal }) => goal.key),
      performance.now(),
    );
  };

  const update = (
    goals: readonly MissionGoal[],
    marks: GoalMarks,
    bookOpen: boolean,
    infoRows: readonly MissionInfoRow[],
    modeMark: string | null,
  ): void => {
    lastMarks = marks;
    const read = clock.due(performance.now());
    if (read.length > 0) marks.read(read);
    // The key is rebound live from the settings.
    const bookKey = deps.bookKey();
    if (
      seen !== null &&
      seen.goals === goals &&
      seen.version === marks.version &&
      seen.bookOpen === bookOpen &&
      seen.bookKey === bookKey &&
      seen.infoRows === infoRows &&
      seen.modeMark === modeMark
    ) {
      return;
    }
    seen = { goals, version: marks.version, bookOpen, bookKey, infoRows, modeMark };
    paint(goals, marks, bookOpen, infoRows, modeMark);
  };

  const repaint = (): void => {
    if (seen !== null && lastMarks !== null)
      paint(seen.goals, lastMarks, seen.bookOpen, seen.infoRows, seen.modeMark);
  };

  column.onChange('goals', repaint);

  dock.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target === null) return;
    if (target.closest('[data-fold]') !== null) {
      deps.cue('confirm');
      column.toggle('goals');
      unroll = column.open() === 'goals';
      repaint();
    } else if (target.closest('[data-book]') !== null) {
      deps.cue('confirm');
      deps.onOpenBook();
    }
  });

  return {
    update,
    dispose: () => {
      column.present('goals', false);
      dock.remove();
    },
  };
}
