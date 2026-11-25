import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createPopover, type Popover } from '../../shell/popover.js';
import { RULE_FILTERS, type RuleFilter } from './query.js';
import { findCandidates, type UseCandidate } from './uses.js';

/** What the popover shows of the list's filters. */
export interface FilterState {
  readonly filters: ReadonlySet<RuleFilter>;
  readonly uses: UseCandidate | null;
  /** Whether the map's problems are known, without which „Z uwagami” has nothing to read. */
  readonly warningsKnown: boolean;
}

export interface FilterPopoverDeps {
  readonly words: EditorMessages['rules']['list'];
  /** The editor's frame, which the popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly anchor: HTMLButtonElement;
  readonly state: () => FilterState;
  readonly candidates: () => readonly UseCandidate[];
  readonly toggle: (filter: RuleFilter) => void;
  readonly use: (candidate: UseCandidate | null) => void;
}

export interface FilterPopover {
  readonly open: boolean;
  toggle(): void;
  close(): void;
  /** Show the list's filters as they are now. */
  redraw(): void;
  dispose(): void;
}

/**
 * „Filtry” (UI.md "Rule list"): a toggle per filter, then „Które używają”, a field that finds the
 * players, points, areas and groups by name as the author types and keeps the one chosen. The popover
 * is made when it first opens.
 */
export function createFilterPopover(deps: FilterPopoverDeps): FilterPopover {
  const { words } = deps;
  let popover: Popover | null = null;
  let query = '';

  const title = element('h3', 'on-section');
  write(title, words.filters.title);
  const toggles = element('div', 'editor-rules__filters');
  const buttons = RULE_FILTERS.map((filter) => {
    const toggle = button('on-button');
    write(toggle, words.filters.toggles[filter].label);
    toggle.addEventListener('click', () => {
      if (!isDisabled(toggle)) deps.toggle(filter);
    });
    toggles.append(toggle);
    return { filter, toggle };
  });
  const usesTitle = element('h3', 'on-section');
  write(usesTitle, words.filters.uses);
  const chosen = element('p', 'editor-rules__chosen');
  const fieldBox = element(
    'label',
    'on-res-field on-res-field--search editor-rules__uses-field',
    GLYPH.search,
  );
  const field = quietTextField(element('input', ''));
  fieldBox.append(field);
  field.type = 'search';
  field.placeholder = words.filters.usesPlaceholder;
  field.setAttribute('aria-label', words.filters.usesLabel);
  const hits = element('ul', 'editor-rules__hits');
  field.addEventListener('input', () => {
    query = field.value;
    drawHits();
  });

  function drawHits(): void {
    const found = findCandidates(deps.candidates(), query, words.filters.kinds);
    if (found.length === 0 && query.trim() !== '') {
      const none = element('li', 'editor-note');
      write(none, words.filters.usesNone);
      hits.replaceChildren(none);
      return;
    }
    hits.replaceChildren(
      ...found.map((candidate) => {
        const hit = button('editor-rules__hit');
        const name = element('span', '');
        write(name, candidate.name);
        const kind = element('small', '');
        write(kind, words.filters.kinds[candidate.kind]);
        hit.append(name, kind);
        // The keyboard stays in the field, since the hits are drawn anew.
        hit.addEventListener('click', () => {
          query = '';
          field.value = '';
          field.focus();
          deps.use(candidate);
        });
        const line = element('li', '');
        line.append(hit);
        return line;
      }),
    );
  }

  function draw(): void {
    const { filters, uses, warningsKnown } = deps.state();
    for (const { filter, toggle } of buttons) {
      setAttribute(toggle, 'aria-pressed', String(filters.has(filter)));
      const waits = filter === 'warnings' && !warningsKnown;
      setDisabled(toggle, waits);
      setTip(toggle, waits ? words.filters.warningsWait : words.filters.toggles[filter].tip);
    }
    chosen.replaceChildren();
    chosen.hidden = uses === null;
    if (uses !== null) {
      const label = element('span', '');
      write(
        label,
        formatMessage(words.filters.chosen, { kind: words.filters.kinds[uses.kind], name: uses.name }),
      );
      const remove = button('on-button');
      write(remove, words.filters.remove);
      remove.addEventListener('click', () => {
        field.focus();
        deps.use(null);
      });
      chosen.append(label, remove);
    }
    drawHits();
  }

  const made = (): Popover => {
    if (popover === null) {
      popover = createPopover(deps.frame(), deps.anchor, 'editor-rules__filterbox', words.filters.title);
      popover.body.append(title, toggles, usesTitle, chosen, fieldBox, hits);
    }
    return popover;
  };
  return {
    get open() {
      return popover?.open === true;
    },
    toggle() {
      const shown = made();
      draw();
      shown.toggle();
    },
    close: () => popover?.close(),
    redraw() {
      if (popover?.open === true) draw();
    },
    dispose: () => popover?.dispose(),
  };
}
