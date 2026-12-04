import type { Neighbourhood } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  setValue,
  write,
} from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage } from '../../../../i18n/index.js';
import { createSearchField } from '../../../controls/search-field.js';
import { lineGlyph } from '../../../shell/glyphs.js';
import type { FlowLevel } from './layout.js';
import type { FlowTarget } from './lighting.js';
import { spotKey } from './plans/search.js';
import { FLOW_SCALE, SLIDER_STEPS, sliderPosition, sliderScale, steppedScale } from './scale.js';
import type { RuleFlowView } from './view.js';

/** The levels of detail, nearest first, each by its glyph. */
const LEVEL_GLYPHS: readonly (readonly [FlowLevel, string])[] = [
  /* Two cards one over the other. */
  ['full', lineGlyph('<path d="M4 4h16v7H4zM4 14h16v7H4z"/>')],
  /* Four lines. */
  ['compact', lineGlyph('<path d="M4 5h16M4 10h16M4 15h16M4 20h16"/>')],
  /* Short bars in three columns. */
  ['overview', lineGlyph('<path d="M3 5h4M3 9h4M3 13h4M10 5h4M10 9h4M17 5h4M17 9h4M17 13h4M17 17h4"/>')],
];
/** The keys that step the zoom slider in, and out, as the − and + beside it do. */
const SLIDER_IN_KEYS: ReadonlySet<string> = new Set(['ArrowRight', 'ArrowUp']);
const SLIDER_OUT_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowDown']);
/* A cross. */
const LEAVE_GLYPH = lineGlyph('<path d="M6 6l12 12M18 6 6 18"/>');
/* An arrow to a column at the right edge. */
const BAND_GLYPH = lineGlyph('<path d="M3 12h11M10 8l4 4-4 4M18 4v16"/>');

/** A toggle of the window head: its label, or below the head's width for labels its glyph alone. */
export function headToggle(glyph: string, label: string, tip: string): HTMLButtonElement {
  const press = button('editor-flow__toggle', glyph);
  const text = element('span', 'editor-flow__toggle-label');
  write(text, label);
  press.append(text);
  setAttribute(press, 'aria-label', label);
  setTip(press, tip);
  return press;
}

/** A head toggle pressed while it is on, starting at `on`, each press flipping it and telling `flip`. */
export function flipToggle(
  glyph: string,
  label: string,
  tip: string,
  on: boolean,
  flip: (on: boolean) => void,
) {
  const press = headToggle(glyph, label, tip);
  let shown = on;
  const set = (next: boolean): void => {
    shown = next;
    setAttribute(press, 'aria-pressed', String(next));
  };
  press.addEventListener('click', () => {
    set(!shown);
    flip(shown);
  });
  set(on);
  return { button: press, set };
}

export interface FlowHeadDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly tag: string;
  readonly view: RuleFlowView;
  /** The rules the list's search language finds for `search`. */
  readonly matches: (search: string) => ReadonlySet<RuleId>;
  /** The rules among them whose name or number holds `search`, which Enter steps to first. */
  readonly named: (search: string) => ReadonlySet<RuleId>;
  /** The rules the list shows while its search or a filter narrows it, else null. */
  readonly listShown: () => ReadonlySet<RuleId> | null;
  /** The rules that name place `id` and its name; null for a place the script lacks. */
  readonly place: (id: string) => { readonly rules: ReadonlySet<RuleId>; readonly name: string } | null;
  /** „#12 „Fala 2”” */
  readonly title: (id: RuleId) => string;
  /** The zoom (`scale.ts`) and the level of detail shown first. */
  readonly scale: number;
  readonly level: FlowLevel;
  /** Where the keyboard goes when Esc leaves an empty search field. */
  readonly leave: () => void;
}

/** The window head's controls of the flow: the focused rule, the place chosen on the map, the list's
 *  filter followed, the search, the way to the plans, the level of detail and the zoom. */
export interface FlowHead {
  readonly element: HTMLElement;
  /** Read the search again over a changed script or list. */
  update(): void;
  /** The zoom shown is `scale` (`scale.ts`). */
  zoomed(scale: number): void;
  /** The level of detail shown is `level`. */
  levelShown(level: FlowLevel): void;
  focused(neighbourhood: Neighbourhood | null): void;
  /** Dim every rule that does not name place `id`, chosen on the map; false for a place the script lacks. */
  filterPlace(id: string): boolean;
}

/** The rules both narrowings keep; null keeps every rule. */
function both(
  kept: ReadonlySet<RuleId> | null,
  next: ReadonlySet<RuleId> | null,
): ReadonlySet<RuleId> | null {
  if (kept === null || next === null) return kept ?? next;
  const found = new Set<RuleId>();
  for (const id of next) if (kept.has(id)) found.add(id);
  return found;
}

/** The rules of `found` in the order Enter steps through them: those of `named` first, each part in the
 *  board's order `board`. */
export function hitOrder(
  board: readonly RuleId[],
  found: ReadonlySet<RuleId>,
  named: ReadonlySet<RuleId>,
): readonly RuleId[] {
  const hits = board.filter((id) => found.has(id));
  return [...hits.filter((id) => named.has(id)), ...hits.filter((id) => !named.has(id))];
}

export function createFlowHead(deps: FlowHeadDeps): FlowHead {
  const { words, view } = deps;
  const root = element('div', 'editor-flow__tools');

  // ---------- the neighbourhood shown ----------
  const focusBar = element('span', 'editor-flow__focus');
  const focusName = element('b', 'editor-flow__focus-name');
  setTip(focusName, words.focusTip);
  const leftOut = element('small', 'editor-flow__focus-out');
  const leave = button('editor-flow__icon', LEAVE_GLYPH);
  setAttribute(leave, 'aria-label', words.focusLeave);
  setTip(leave, words.focusLeave);
  leave.addEventListener('click', () => view.focus(null));
  focusBar.append(focusName, leftOut, leave);
  setHidden(focusBar, true);

  // ---------- the place chosen on the map ----------
  const placeBar = element('span', 'editor-flow__focus editor-flow__focus--place');
  const placeName = element('b', 'editor-flow__focus-name');
  setTip(placeName, words.placeTip);
  const placeClear = button('editor-flow__icon', LEAVE_GLYPH);
  setAttribute(placeClear, 'aria-label', words.focusLeave);
  setTip(placeClear, words.focusLeave);
  /** The place chosen on the map whose rules alone show undimmed. */
  let placeId: string | null = null;
  const choosePlace = (id: string | null): void => {
    placeId = id;
    const name = id === null ? null : (deps.place(id)?.name ?? null);
    setHidden(placeBar, name === null);
    if (name !== null) write(placeName, name);
    stepped = -1;
    update();
  };
  placeClear.addEventListener('click', () => choosePlace(null));
  placeBar.append(placeName, placeClear);
  setHidden(placeBar, true);

  // ---------- the list's filter, followed until its cross or the filter's end ----------
  const listBar = element('span', 'editor-flow__focus editor-flow__focus--place');
  const listName = element('b', 'editor-flow__focus-name');
  write(listName, words.asList);
  setTip(listBar, words.asListTip);
  const listStop = button('editor-flow__icon', LEAVE_GLYPH);
  setAttribute(listStop, 'aria-label', words.asListStop);
  setTip(listStop, words.asListStop);
  /** The author stopped following the list's filter, until the list shows every rule again. */
  let listLeft = false;
  listStop.addEventListener('click', () => {
    listLeft = true;
    stepped = -1;
    update();
  });
  listBar.append(listName, listStop);

  // ---------- the search, as the list's, dimming what it does not find ----------
  const field = createSearchField(
    { placeholder: words.search, label: words.searchLabel, tip: words.searchTip },
    'editor-flow__search',
    () => {
      stepped = -1;
      update();
    },
    deps.leave,
  );
  const count = element('span', 'editor-flow__count');
  count.setAttribute('aria-live', 'polite');
  const band = button('editor-flow__icon', BAND_GLYPH);
  setAttribute(band, 'aria-label', words.plans.title);
  setTip(band, words.plans.title);
  band.addEventListener('click', () => view.plans.revealBand());
  /** The matches in Enter's order, the one stepped to and its place there, -1 before a step. */
  let order: readonly FlowTarget[] = [];
  let current: FlowTarget | null = null;
  let stepped = -1;
  const keyOf = (target: FlowTarget): string =>
    target.kind === 'rule' ? target.rule : `plan ${spotKey(target)}`;
  const markFound = (target: FlowTarget | null): void => {
    view.markFound(target?.kind === 'rule' ? target.rule : null);
    view.plans.markFound(target?.kind === 'plan' ? target : null);
  };

  function update(): void {
    // A place an undo took away no longer narrows the flow.
    const placed = placeId === null ? null : deps.place(placeId);
    if (placeId !== null && placed === null) {
      choosePlace(null);
      return;
    }
    const search = field.input.value;
    const typing = search.trim() !== '';
    const typed = typing ? deps.matches(search) : null;
    const listed = deps.listShown();
    if (listed === null) listLeft = false;
    const following = listed !== null && !listLeft;
    setHidden(listBar, !following);
    setHidden(band, !view.plans.any());
    const found = [typed, following ? listed : null, placed?.rules ?? null].reduce(both, null);
    view.match(found);
    const plans = typing ? view.plans.find(search) : null;
    view.plans.match(plans?.keys ?? null);
    const rules =
      found === null ? [] : hitOrder(view.order(), found, typed === null ? new Set() : deps.named(search));
    order = [
      ...rules.map((rule): FlowTarget => ({ kind: 'rule', rule })),
      ...(plans?.spots ?? []).map((spot): FlowTarget => ({ kind: 'plan', ...spot })),
    ];
    const currentKey = current === null ? null : keyOf(current);
    const at = stepped < 0 ? -1 : order.findIndex((each) => keyOf(each) === currentKey);
    stepped = at;
    if (at < 0) {
      current = null;
      markFound(null);
    }
    setHidden(count, found === null && plans === null);
    write(
      count,
      at < 0 ? String(order.length) : formatMessage(words.matchAt, { at: at + 1, count: order.length }),
    );
    setTip(count, countText(words.matchesTip, order.length, deps.tag));
  }
  field.input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || order.length === 0) return;
    event.preventDefault();
    const by = event.shiftKey ? -1 : 1;
    stepped = stepped < 0 ? (by > 0 ? 0 : order.length - 1) : (stepped + by + order.length) % order.length;
    current = order[stepped] ?? null;
    markFound(current);
    write(count, formatMessage(words.matchAt, { at: stepped + 1, count: order.length }));
  });

  // ---------- the level of detail, then the zoom: out, the slider, in ----------
  const levels = element('span', 'editor-flow__levels');
  levels.setAttribute('role', 'group');
  levels.setAttribute('aria-label', words.levelLabel);
  const levelButtons = LEVEL_GLYPHS.map(([level, glyph]) => {
    const press = button('editor-flow__icon', glyph);
    setAttribute(press, 'aria-label', words.levels[level]);
    setTip(press, words.levels[level]);
    press.addEventListener('click', () => view.setLevel(level));
    levels.append(press);
    return { level, press };
  });
  const zooms = element('span', 'editor-flow__zooms');
  zooms.setAttribute('role', 'group');
  zooms.setAttribute('aria-label', words.zoomLabel);
  /** The zoom shown. */
  let shown = deps.scale;
  const zoomButton = (glyph: string, label: string, direction: 1 | -1): HTMLButtonElement => {
    const press = button('editor-flow__icon', glyph);
    setAttribute(press, 'aria-label', label);
    setTip(press, label);
    press.addEventListener('click', () => view.zoom(steppedScale(shown, direction)));
    return press;
  };
  const zoomOut = zoomButton(GLYPH.minus, words.zoomOut, -1);
  const zoomIn = zoomButton(GLYPH.plus, words.zoomIn, 1);
  const slider = element('input', 'editor-flow__zoom-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(SLIDER_STEPS);
  slider.step = 'any';
  setAttribute(slider, 'aria-label', words.zoomLabel);
  slider.addEventListener('input', () => view.zoom(sliderScale(Number(slider.value))));
  // An arrow key steps as − and + do; the slider's own step is a drag's.
  slider.addEventListener('keydown', (event) => {
    const direction = SLIDER_IN_KEYS.has(event.key) ? 1 : SLIDER_OUT_KEYS.has(event.key) ? -1 : 0;
    if (direction === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    view.zoom(steppedScale(shown, direction));
  });
  zooms.append(zoomOut, slider, zoomIn);
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  const levelShown = (level: FlowLevel): void => {
    for (const { level: each, press } of levelButtons)
      setAttribute(press, 'aria-pressed', String(each === level));
  };
  const zoomed = (scale: number): void => {
    shown = scale;
    const text = percent.format(scale);
    setTip(slider, text);
    setValue(slider, String(sliderPosition(scale)));
    setAttribute(slider, 'aria-valuetext', text);
    setDisabled(zoomOut, scale <= FLOW_SCALE.least);
    setDisabled(zoomIn, scale >= FLOW_SCALE.most);
  };
  levelShown(deps.level);
  zoomed(deps.scale);

  root.append(focusBar, placeBar, listBar, field.element, count, band, levels, zooms);
  update();

  return {
    element: root,
    update,
    zoomed,
    levelShown,
    focused(neighbourhood) {
      setHidden(focusBar, neighbourhood === null);
      if (neighbourhood !== null) {
        write(focusName, deps.title(neighbourhood.rule));
        setHidden(leftOut, neighbourhood.leftOut === 0);
        write(leftOut, formatMessage(words.focusLeftOut, { count: neighbourhood.leftOut }));
        setTip(leftOut, countText(words.focusLeftOutTip, neighbourhood.leftOut, deps.tag));
      }
      // The matches follow the rules shown.
      stepped = -1;
      update();
    },
    filterPlace(id) {
      if (deps.place(id) === null) return false;
      choosePlace(id);
      return true;
    },
  };
}
