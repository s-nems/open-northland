import type { Seat } from '@open-northland/data';
import {
  flowNeighbourhood,
  type Neighbourhood,
  type PlanCard,
  type RuleFlow,
  type ShortForm,
} from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { element, setStyleVar } from '../../../../hud/dom/parts/dom.js';
import type { RuleRowView } from '../../../reading/reading.js';
import { createArrowLayer } from './arrows.js';
import { createBoardPlace } from './board-place.js';
import type { CardFacts, CardSource } from './card.js';
import { createCardLayer } from './card-layer.js';
import { createFlowEditing, type FlowEdits } from './editing/editing.js';
import { watchFlowGestures } from './gestures.js';
import { drawHeads, type FlowHeads } from './heads.js';
import { heldFinder } from './held.js';
import {
  cardRect,
  editable,
  type FlowGrid,
  type FlowLevel,
  flowGrid,
  revealScroll,
  rulesIn,
  type ScrollBox,
  sameBox,
  sameRange,
  type VisibleRange,
  visibleRange,
} from './layout.js';
import { createFlowLights, type FlowTarget, type LitContext, watchHover } from './lighting.js';
import { createOverviewLayer, DIM_BAR, overviewLook, watchPixelRatio } from './overview.js';
import { watchPan } from './pan.js';
import { arrowArea } from './plans/band.js';
import { createBandView, type FlowPlans } from './plans/band-view.js';
import type { PlanCardSource } from './plans/card.js';
import { createPlanLayer } from './plans/layer.js';
import { createFlowRouting } from './routing.js';
import { boardScale, clampScale, NATURAL_SCALE } from './scale.js';
import { createOverviewSpot } from './spot.js';
import { createCardSpotlight, FLASH_MS } from './spotlight.js';
import { watchWheelZoom } from './wheel.js';

/** Editor design value: past this many lines a flow draws its arrows faint until a card is hovered. */
const DENSE_LINES = 120;

export interface FlowViewSource extends CardSource, PlanCardSource {
  /** What rule `id`'s row in the list shows. */
  row(id: RuleId): RuleRowView;
  short(id: RuleId): ShortForm;
  /** Open rule `id` as a click on its row in the list does. */
  open(id: RuleId): void;
  /** Put the keyboard in the open rule's name, its text selected. */
  focusName(): void;
  /** The pointer came to rest on `target`, or left every target for null. */
  hovered(target: FlowTarget | null): void;
  readonly edits: FlowEdits;
}

/** What the view tells its holder of the author's own changes to it. */
export interface FlowViewEvents {
  /** The zoom changed to `scale` (`scale.ts`). */
  zoomed(scale: number): void;
  /** The level of detail changed to `level`. */
  levelShown(level: FlowLevel): void;
  /** The neighbourhood shown, or null for the whole flow again. */
  focused(neighbourhood: Neighbourhood | null): void;
  /** The author opened rule `id` from its card, `clicked` for a click on it, or a gesture made it. */
  opened(id: RuleId, clicked: boolean): void;
  /** A double click on rule `id`'s card showed its neighbourhood. */
  doubled(id: RuleId): void;
  /** A click on `seat`'s plan card opened it, on the field `path` of the plan names, or at its start. */
  planOpened(seat: Seat, path: readonly (string | number)[] | null): void;
  /** Drawing a link that switches a rule off turned on the links that switch rules off. */
  offShown(): void;
}

/** A point of the scrolled view in design px from its top left corner. */
export interface ViewPoint {
  readonly x: number;
  readonly y: number;
}

/** The flow of a script: its rules' cards in columns with arrows among them and its computer plans in
 *  a band to their right, built only for the part scrolled into view. It stands on its own, so a window
 *  or a panel may hold it. */
export interface RuleFlowView {
  readonly element: HTMLElement;
  readonly plans: FlowPlans;
  /** Show `flow` and `plans`, whose cards read the documents in `reads`: a new flow or a changed
   *  document builds it anew, the same ones keep what is built. */
  show(flow: RuleFlow, plans: readonly PlanCard[], reads: readonly unknown[]): void;
  /** Mark rule `id`'s card as the open one, scrolled into view with `reveal`. */
  markOpen(id: RuleId | null, reveal: boolean): void;
  /** Draw the links that switch rules off too. */
  showOff(shown: boolean): void;
  /** Zoom the board to `scale` (`scale.ts`) at the level shown, the grid under `anchor`, a point of the
   *  view, kept under it; without one, the open rule's card while it is in view, else the match stepped
   *  to, else the card at the view's middle. */
  zoom(scale: number, anchor?: ViewPoint): void;
  /** Show the cards at `level` at the same zoom, the open rule's card kept in place while it is in view,
   *  else the match stepped to, else the card at the view's middle. */
  setLevel(level: FlowLevel): void;
  /** Show rule `id`'s neighbourhood alone, or the whole flow again for null. */
  focus(id: RuleId | null): void;
  /** Dim every rule shown but `found`; null dims none. */
  match(found: ReadonlySet<RuleId> | null): void;
  /** Mark rule `id` as the match stepped to, scrolled into view. */
  markFound(id: RuleId | null): void;
  /** Let go of what the pointer lit, as its leaving does. */
  unlight(): void;
  /** Light nothing under the pointer until it moves: the view just showed under it. */
  rest(): void;
  /** Scroll rule `id`'s card into view, centred, when it is not wholly in it. */
  reveal(id: RuleId): void;
  /** Run `change`, which resizes the view, the author's place on the board kept. */
  keepPlace(change: () => void): void;
  /** Bring the cards of `ids` into view after an edit, the first and the rest when they fit beside it,
   *  and flash them. */
  spotlight(ids: readonly RuleId[]): void;
  /** Whether an arrow is selected. */
  linkSelected(): boolean;
  /** Let go of the selected arrow. */
  dropLink(): void;
  /** The rules shown, column by column, each top down. */
  order(): readonly RuleId[];
  listen(events: FlowViewEvents): void;
  dispose(): void;
}

export function createRuleFlowView(source: FlowViewSource): RuleFlowView {
  const words = source.words.flow;
  const root = element('div', 'editor-flow');
  root.setAttribute('aria-label', words.title);
  setStyleVar(root, '--editor-flow-flash-ms', `${FLASH_MS}ms`);
  const heads = element('div', 'editor-flow__heads');
  const headRow = element('div', 'editor-flow__headrow');
  heads.append(headRow);
  const body = element('div', 'editor-flow__body');
  const overview = createOverviewLayer();
  const scroll = element('div', 'editor-flow__scroll');
  // The view takes the keyboard where no card holds it: an arrow selected, a menu closed, the card that
  // held it taken away.
  scroll.tabIndex = -1;
  const canvas = element('div', 'editor-flow__canvas');
  const separators = element('div', 'editor-flow__separators');
  const arrows = createArrowLayer(words.shownMark);
  const spot = createOverviewSpot(canvas, (target) =>
    target.kind === 'rule' ? source.title(target.rule) : source.seatText(target.seat),
  );
  /** The controls over the cards that keep their size on screen at every zoom. */
  const controls = element('div', 'editor-flow__controls');
  controls.append(spot.element);
  canvas.append(separators, arrows.svg, arrows.marks, controls);
  const plans = createPlanLayer(source, canvas, scroll);
  /** The board's drawn size, which the scroll extends to: a change of the canvas's scale alone may
   *  leave the browser's scroll size stale while nothing on the board is laid out anew. */
  const extent = element('div', 'editor-flow__extent');
  scroll.append(extent, canvas);
  body.append(overview.canvas, scroll);
  root.append(heads, body);

  let events: FlowViewEvents | null = null;
  let whole: RuleFlow | null = null;
  let near: Neighbourhood | null = null;
  let reads: readonly unknown[] = [];
  /** The author's zoom, the level shown and the factor that level's board is drawn at. */
  let scale = NATURAL_SCALE;
  let level: FlowLevel = 'compact';
  let drawn = boardScale(scale, level);
  /** The rule columns alone, and grown by the plan band, which the canvas is. */
  let ruleGrid: FlowGrid | null = null;
  let grid: FlowGrid | null = null;
  let columnHeads: FlowHeads | null = null;
  const routing = createFlowRouting();
  let offShown = false;
  let open: RuleId | null = null;
  let found: ReadonlySet<RuleId> | null = null;
  let current: RuleId | null = null;
  let shownRange: VisibleRange | null = null;
  let shownPlans = '';
  let shownBox: ScrollBox | null = null;
  const followHeads = (): void => {
    headRow.style.transform = `translateX(${-scroll.scrollLeft}px)`;
  };
  const board = createBoardPlace({
    scroll,
    grid: () => grid,
    box: () => box(),
    scale: () => drawn,
    scrolled() {
      followHeads();
      paint(false);
    },
  });
  /** Run `change`, the author's place on the board kept, on the open card while it shows. */
  const keepPlace = (change: () => void): void => board.keep(change, { prefer: [open] });
  const spotlights = createCardSpotlight({
    scroll,
    grid: () => grid,
    box: () => box(),
    card: (id) => cards.mounted(id),
    dress: (ids) => cards.dress(ids),
    scrollTo: board.to,
  });
  const { spotlight } = spotlights;
  const cards = createCardLayer(source, canvas, scroll, {
    open: () => open,
    lit: (id) => lights.shown()?.rules.has(id) === true,
    litLink: (link) => lights.shown()?.links.has(link) === true,
    dim: (id) => found !== null && !found.has(id),
    found: () => current,
    flashing: (id) => spotlights.flashing(id),
  });
  const openCard = (id: RuleId, clicked = false): void => {
    source.open(id);
    if (level !== 'overview') events?.opened(id, clicked);
  };
  const editing = createFlowEditing({
    words,
    edits: source.edits,
    root,
    canvas,
    controls,
    scroll,
    arrows,
    grid: () => grid,
    flow: () => shown(),
    open: () => open,
    cardAt: (node) => cards.ruleAt(node),
    card: (id) => cards.mounted(id),
    select: (id) => openCard(id),
    focusName: () => source.focusName(),
    spotlight: (ids) => spotlight(ids),
    offDrawn() {
      setOffShown(true);
      events?.offShown();
    },
  });
  const cardAt = (target: EventTarget | null): RuleId | undefined => {
    if (!(target instanceof Element)) return undefined;
    if (target.closest('.editor-flow__spot') === null) return editing.ruleAt(target) ?? cards.ruleAt(target);
    const spotted = spot.target();
    return spotted?.kind === 'rule' ? spotted.rule : undefined;
  };
  /** The bar fills of the overview, read per flow shown. */
  const fills = new Map<RuleId, string>();

  const shown = (): RuleFlow | null => near?.flow ?? whole;
  const dimmed = (id: RuleId): boolean => found !== null && !found.has(id);
  /** The scrolled part of the board in board px: the view's scroll px over the board's scale. */
  const box = (): ScrollBox => ({
    left: scroll.scrollLeft / drawn,
    top: scroll.scrollTop / drawn,
    width: scroll.clientWidth / drawn,
    height: scroll.clientHeight / drawn,
  });

  function factsOf(id: RuleId): CardFacts | null {
    const flow = shown();
    const card = flow?.cards.get(id);
    const place = grid?.places.get(id);
    if (flow === null || grid === null || card === undefined || place === undefined) return null;
    const row = source.row(id);
    // A rule without a name reads its short form in its row already.
    const short = row.short ?? source.short(id);
    return { grid, place, card, row, short, stubs: routing.stubsAt(id) };
  }

  // ---------- the overview: one canvas under the scrolled grid ----------
  const seatFill = (seat: Seat | undefined): string =>
    (seat === undefined ? undefined : source.seatChip(seat)?.fill) ?? overview.tone('--editor-flow-bar');
  const look = overviewLook({
    tone: overview.tone,
    fill(id) {
      const known = fills.get(id);
      if (known !== undefined) return known;
      const fill = seatFill(shown()?.cards.get(id)?.seats[0]);
      fills.set(id, fill);
      return fill;
    },
    faded: (id) => dimmed(id) || shown()?.cards.get(id)?.skip === true,
    lit: () => lights.hovered(),
    found: () => current,
    open: () => open,
    dense: () => root.hasAttribute('data-dense'),
  });
  /** Follows the screen's pixel ratio once the overview showed. */
  let stopRatio: (() => void) | null = null;
  /** Size the overview's canvas to the view while it shows; whether that cleared it. */
  function sizeOverview(): boolean {
    if (level !== 'overview') return false;
    stopRatio ??= watchPixelRatio(refit);
    // Device px over the frame's design px, the frame's scale times the screen's.
    const onScreen = scroll.getBoundingClientRect().width / scroll.offsetWidth || 1;
    return overview.resize(scroll.clientWidth, scroll.clientHeight, onScreen * devicePixelRatio);
  }
  /** The view changed size or the screen its ratio: a canvas sized anew is blank, so the overview draws
   *  again in the same turn, never a frame later. */
  function refit(): void {
    if (sizeOverview()) paint(true);
    else schedule();
  }
  function sizeExtent(): void {
    if (grid === null) return;
    extent.style.width = `${grid.width * drawn}px`;
    extent.style.height = `${grid.height * drawn}px`;
  }
  /** Draw the board at its scale: the canvas, which the scroll follows, the controls on it that keep
   *  their size on screen, and the column heads. */
  function applyScale(): void {
    canvas.style.transform = `scale(${drawn})`;
    sizeExtent();
    // Set on the few controls alone: on the canvas it would restyle every card.
    setStyleVar(controls, '--editor-flow-unscale', String(1 / drawn));
    columnHeads?.place(drawn);
  }
  applyScale();

  /** Build what the scrolled view and its margin show, and take away what left it. */
  function paint(force: boolean): void {
    if (grid === null) return;
    const now = box();
    const range = visibleRange(grid, now);
    if (level === 'overview') {
      if (!force && sameBox(shownBox, now)) return;
      shownBox = now;
      overview.draw(
        grid,
        now,
        rulesIn(grid, range),
        routing.shapesIn(grid, range),
        look,
        plans.overview(grid, range, now, lights.hovered(), seatFill, DIM_BAR),
        drawn,
      );
      return;
    }
    const plansKey = plans.mount(grid, now);
    if (!force && shownRange !== null && sameRange(range, shownRange) && plansKey === shownPlans) return;
    shownRange = range;
    shownPlans = plansKey;
    cards.mount(new Set(rulesIn(grid, range)), factsOf);
    const area = arrowArea(grid, plans.band(), range, now);
    arrows.draw(routing.shapesIn(grid, range), plans.lines(grid, range, now), area, editable(level));
  }
  let frame = 0;
  const schedule = (): void => {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      paint(false);
    });
  };
  /** Redraw the overview once this frame, as a look of it changed. */
  const repaint = (): void => {
    shownBox = null;
    schedule();
  };
  scroll.addEventListener('scroll', () => {
    followHeads();
    schedule();
  });
  const resized = new ResizeObserver(refit);
  resized.observe(scroll);

  /** Every built card forgotten, which the next paint builds anew. */
  function forgetBuilt(): void {
    cards.forget();
    plans.forget();
    fills.clear();
    shownRange = null;
    shownBox = null;
  }
  /** Run `change`, which builds the cards anew, the keyboard kept on the card or plan line it was on,
   *  else in the view where that one is built no more. */
  function keepingKeyboard(change: () => void): void {
    const held = heldFinder({
      canvas,
      ruleAt: cards.ruleAt,
      card: cards.mounted,
      plan: plans.mounted,
    });
    change();
    if (held !== null && !canvas.contains(document.activeElement))
      (held() ?? scroll).focus({ preventScroll: true });
  }
  /** Every built card forgotten and the visible ones built again. */
  function rebuild(): void {
    keepingKeyboard(() => {
      forgetBuilt();
      paint(true);
    });
  }

  /** The arrows draw faint while the lines they draw outnumber `DENSE_LINES`, each line counted once. */
  function markDensity(): void {
    const flow = shown();
    if (flow === null || grid === null) return;
    const placed = grid;
    let lines = routing.lines(flow);
    for (const link of plans.links().all) if (!link.bundled && placed.places.has(link.from)) lines += 1;
    root.toggleAttribute('data-dense', lines > DENSE_LINES);
  }

  /** The plan band laid out anew over the rule columns, the canvas sized to both. */
  function placeBand(): void {
    if (ruleGrid === null) return;
    grid = plans.place(ruleGrid, level);
    canvas.style.width = `${grid.width}px`;
    canvas.style.height = `${grid.height}px`;
    sizeExtent();
  }

  function reroute(): void {
    const flow = shown();
    if (flow !== null && grid !== null) routing.route(flow, grid, offShown);
  }

  /** The grid laid out anew for the flow shown at the level, with its routes and heads; false while no
   *  flow shows. Its cards are built by the paint after a `forgetBuilt`. */
  function layOut(): boolean {
    const flow = shown();
    if (flow === null) return false;
    ruleGrid = flowGrid(flow, level, near?.startKept ?? true);
    placeBand();
    if (grid === null) return false;
    reroute();
    plans.file(grid);
    root.dataset.level = level;
    markDensity();
    const overviewShown = level === 'overview';
    arrows.svg.style.display = overviewShown ? 'none' : '';
    arrows.marks.hidden = overviewShown;
    if (overviewShown) sizeOverview();
    else overview.clear();
    spot.hide();
    const placed = grid;
    // A neighbourhood closes its columns up: a column's step is its first rule's in the whole flow.
    columnHeads = drawHeads(headRow, separators, grid, plans.band(), words, (at) => {
      const first = placed.columns[at]?.rules[0];
      return (first === undefined ? undefined : whole?.cards.get(first)?.column) ?? at;
    });
    columnHeads.place(drawn);
    lights.hover(null);
    lights.reread();
    return true;
  }
  /** The grid laid out anew for the flow shown at the level, everything on it built again. */
  function relayout(): void {
    if (!layOut()) return;
    rebuild();
    editing.relaid();
  }

  const band = createBandView({
    layer: plans,
    source,
    grid: () => grid,
    box,
    placeBand,
    rebuild,
    keepPlace,
    scrollTo: board.to,
    opened: (seat) => lights.selectPlan(seat),
  });

  /** Scroll rule `id`'s card into view, centred, when it is not wholly in it. */
  function reveal(id: RuleId): void {
    const place = grid?.places.get(id);
    if (grid === null || place === undefined) return;
    board.to(revealScroll(cardRect(grid, place), box()));
  }
  /** Zoom to `next`: the board is drawn larger or smaller and only what comes into view is built. */
  function setScale(next: number, anchor?: ViewPoint): void {
    const target = clampScale(next);
    if (target === scale) return;
    board.keep(
      () => {
        scale = target;
        drawn = boardScale(scale, level);
        applyScale();
      },
      { prefer: [open, current], point: anchor },
    );
    paint(false);
    events?.zoomed(scale);
  }
  /** Show `level`: the board is laid out at it and built anew. */
  function setLevel(next: FlowLevel): void {
    if (next === level) return;
    keepingKeyboard(() => {
      board.keep(
        () => {
          level = next;
          drawn = boardScale(scale, level);
          if (layOut()) forgetBuilt();
          applyScale();
        },
        { prefer: [open, current] },
      );
      paint(false);
    });
    editing.relaid();
    events?.levelShown(level);
  }
  function setFocus(id: RuleId | null): void {
    const was = near?.rule ?? null;
    if (whole === null || id === was) return;
    const wasInside = root.contains(document.activeElement);
    near = id === null || !whole.cards.has(id) ? null : flowNeighbourhood(whole, id);
    relayout();
    const centre = near?.rule ?? was;
    if (centre !== null) {
      reveal(centre);
      spotlights.keyboardTo(centre, wasInside);
    }
    events?.focused(near);
  }

  function setOffShown(next: boolean): void {
    if (next === offShown) return;
    keepPlace(() => {
      offShown = next;
      lights.hover(null);
      reroute();
      markDensity();
      lights.reread();
      if (grid !== null) rebuild();
    });
  }

  const stopWheel = watchWheelZoom(scroll, (factor, anchor) => setScale(scale * factor, anchor));

  // ---------- lighting: what the pointer rests on, a click or the open card or plan lights what it leads to ----------
  const litContext = (): LitContext | null => {
    const flow = shown();
    return flow === null ? null : { flow, plans: plans.links(), offShown };
  };
  const lights = createFlowLights({
    context: litContext,
    show(next) {
      root.toggleAttribute('data-lit', next !== null);
      cards.dress();
      plans.dress(next);
      arrows.light(next?.links ?? null);
      if (level === 'overview') repaint();
    },
    hovered(target) {
      source.hovered(target);
      editing.hovered(target?.kind === 'rule' ? target.rule : null);
    },
  });
  /** Where the pointer stood when the view showed under it, until it moved; `moved` once it did. */
  let resting: ViewPoint | null | 'moved' = 'moved';
  const awake = (event: PointerEvent): boolean => {
    if (resting === 'moved') return true;
    if (resting === null) resting = { x: event.clientX, y: event.clientY };
    else if (event.clientX !== resting.x || event.clientY !== resting.y) resting = 'moved';
    return resting === 'moved';
  };
  const panning = watchPan({
    scroll,
    holder: body,
    root,
    began() {
      spot.hide();
      lights.hover(null);
    },
  });
  watchHover({
    canvas,
    scroll,
    spot,
    overview: () => level === 'overview',
    compact: () => level === 'compact',
    grid: () => grid,
    band: () => plans.band(),
    context: litContext,
    ruleAt: cardAt,
    light: lights.hover,
    clicked: (lit) => (lit === null ? lights.release() : lights.pin(lit)),
    // A drag of the board lights nothing it passes over.
    awake: (event) => !panning.panning() && awake(event),
  });
  watchFlowGestures({
    canvas,
    spot,
    level: () => level,
    grid: () => grid,
    band: () => plans.band(),
    box,
    cardAt,
    setLevel,
    focus: setFocus,
    openCard,
    open: (id) => source.open(id),
    toggleFold: band.toggleFold,
    openPlanAt: (spot) => events?.planOpened(spot.seat, band.openAt(spot)),
    doubled: (id) => events?.doubled(id),
    scrollTo: board.to,
  });

  return {
    element: root,
    plans: band,
    show(next, nextPlans, nextReads) {
      const newPlans = plans.show(nextPlans);
      const newFlow = next !== whole || newPlans;
      if (!newFlow && !nextReads.some((read, at) => read !== reads[at])) return;
      whole = next;
      reads = nextReads;
      if (!newFlow) {
        rebuild();
        return;
      }
      // A drag or a menu under way was judged on the script shown before.
      editing.cancel();
      if (newPlans) band.reread();
      const focusOn = near?.rule;
      near = focusOn !== undefined && next.cards.has(focusOn) ? flowNeighbourhood(next, focusOn) : null;
      keepPlace(relayout);
      if (focusOn !== undefined && near === null) events?.focused(null);
    },
    markOpen(id, revealIt) {
      const before = open;
      open = id;
      cards.dress([before, id]);
      lights.selectRule(id);
      editing.relaid();
      if (level === 'overview') repaint();
      if (revealIt && id !== null) reveal(id);
    },
    showOff: setOffShown,
    zoom: setScale,
    setLevel,
    focus: setFocus,
    match(next) {
      found = next;
      root.toggleAttribute('data-search', next !== null);
      cards.dress();
      if (level === 'overview') repaint();
    },
    markFound(id) {
      const before = current;
      current = id;
      cards.dress([before, id]);
      if (level === 'overview') repaint();
      if (id !== null) reveal(id);
    },
    unlight: () => lights.hover(null),
    rest() {
      resting = null;
      lights.hover(null);
    },
    reveal,
    keepPlace,
    spotlight,
    linkSelected: () => editing.linkSelected(),
    dropLink: () => editing.dropLink(),
    order: () => ruleGrid?.columns.flatMap((column) => column.rules) ?? [],
    listen(next) {
      events = next;
    },
    dispose() {
      editing.dispose();
      panning.cancel();
      stopWheel();
      resized.disconnect();
      stopRatio?.();
      cancelAnimationFrame(frame);
    },
  };
}
