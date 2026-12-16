import type { Seat } from '@open-northland/data';
import type { FlowLink, RuleFlow } from '@open-northland/editor/rules';
import { ConditionRef, type RuleId } from '@open-northland/map-format';
import { hubKey, linksOfStub } from './card.js';
import type { FlowGrid } from './layout.js';
import type { PlanBand } from './plans/band.js';
import { type PlanLink, type PlanLinks, rowKey } from './plans/links.js';
import type { PlanSpot } from './plans/search.js';
import { flowRelations } from './relations.js';
import type { OverviewSpot } from './spot.js';

/** What the pointer rests on: a rule's card or one of its marks, or a line of a seat's plan; a null
 *  `ref` stands for the whole plan. */
export type FlowTarget =
  | { readonly kind: 'rule'; readonly rule: RuleId }
  | ({ readonly kind: 'plan' } & PlanSpot);

export type DrawnLink = FlowLink | PlanLink;

/** What is lit while the pointer rests on a target. */
export interface Lit {
  readonly key: string;
  readonly target: FlowTarget;
  readonly rules: ReadonlySet<RuleId>;
  readonly links: ReadonlySet<DrawnLink>;
  /** The plan rows lit, by `rowKey`, and the seats whose plans hold them. */
  readonly rows: ReadonlySet<string>;
  readonly seats: ReadonlySet<Seat>;
}

export interface LitContext {
  readonly flow: RuleFlow;
  readonly plans: PlanLinks;
  readonly offShown: boolean;
}

/** What rule `id`'s card lights with the pointer on `mark` in it: the count of bundled links or the
 *  tribute it shows lights the rules at their other ends, a stub its links and their other stubs;
 *  anywhere else the card lights its drawn links, the rules they reach and the plan rows it sets a
 *  signal for. */
export function ruleLit(context: LitContext, id: RuleId, mark: Element): Lit | null {
  const card = context.flow.cards.get(id);
  if (card === undefined) return null;
  const relations = flowRelations(context.flow);
  const target: FlowTarget = { kind: 'rule', rule: id };
  const none = { rows: new Set<string>(), seats: new Set<Seat>(), links: new Set<DrawnLink>() };
  const hubKeyAt = mark.closest<HTMLElement>('[data-hub]')?.dataset.hub;
  const hub = card.hubs.find((each) => hubKey(each) === hubKeyAt);
  if (hub !== undefined)
    return { key: `${id} ${hubKeyAt}`, target, rules: new Set([id, ...relations.hubEnds(id, hub)]), ...none };
  const stub = mark.closest<HTMLElement>('[data-stub]');
  if (stub !== null) {
    const links = linksOfStub(stub);
    const rules = new Set<RuleId>([id]);
    for (const link of links) rules.add(link.from === id ? link.to : link.from);
    return { key: `${id} ${stub.dataset.stub}`, target, ...none, rules, links: new Set<DrawnLink>(links) };
  }
  const tributeAt = mark.closest<HTMLElement>('[data-tribute]')?.dataset.tribute;
  const tribute = card.tributes.find((each) => each.tribute === tributeAt)?.tribute;
  if (tribute !== undefined)
    return {
      key: `${id} ${tribute}`,
      target,
      rules: new Set([id, ...relations.tributeRules(tribute)]),
      ...none,
    };
  return cardLit(context, id);
}

/** What rule `id`'s card lights as a whole: its drawn links, stubs included, the rules they reach and the
 *  plan rows it sets a signal for. */
export function cardLit(context: LitContext, id: RuleId): Lit {
  const drawn = flowRelations(context.flow).drawnAt(id, context.offShown);
  const links = new Set<DrawnLink>(drawn);
  const rules = new Set<RuleId>([id]);
  for (const link of drawn) rules.add(link.from === id ? link.to : link.from);
  const rows = new Set<string>();
  const seats = new Set<Seat>();
  for (const link of context.plans.ofRule(id)) {
    rows.add(rowKey(link.seat, link.ref));
    seats.add(link.seat);
    if (!link.bundled) links.add(link);
  }
  return { key: id, target: { kind: 'rule', rule: id }, rules, links, rows, seats };
}

/** What row `ref` of `seat`'s plan lights, or the whole plan for null: the rules that set its signals
 *  and their arrows. */
export function planLit(plans: PlanLinks, seat: Seat, ref: ConditionRef | null): Lit {
  const links = plans.ofRow(seat, ref);
  const rows = new Set(links.map((link) => rowKey(link.seat, link.ref)));
  if (ref !== null) rows.add(rowKey(seat, ref));
  return {
    key: ref === null ? `plan ${seat}` : `plan ${rowKey(seat, ref)}`,
    target: { kind: 'plan', seat, ref, task: null },
    rules: new Set(links.map((link) => link.from)),
    links: new Set(links.filter((link) => !link.bundled)),
    rows,
    seats: new Set([seat]),
  };
}

/** The plan target under `node`, an element of a plan card: its task, its row, or the whole plan
 *  elsewhere on it. */
export function planTargetAt(node: Element): PlanSpot | null {
  const plan = node.closest<HTMLElement>('[data-plan]')?.dataset.plan;
  if (plan === undefined) return null;
  const row = ConditionRef.safeParse(node.closest<HTMLElement>('[data-condition]')?.dataset.condition);
  const task = node.closest<HTMLElement>('[data-task]')?.dataset.task;
  return {
    seat: Number(plan),
    ref: row.success ? row.data : null,
    task: task === undefined ? null : Number(task),
  };
}

export interface FlowLightsDeps {
  readonly context: () => LitContext | null;
  /** Show `lit`, or nothing for null. */
  readonly show: (lit: Lit | null) => void;
  /** The pointer came to rest on `target`, or left every target for null. */
  readonly hovered: (target: FlowTarget | null) => void;
}

/** The lighting of the board: what the pointer rests on, else what a click on the board lit, else the
 *  selection, read once per selection and per flow, never per move. A click on the empty board lights
 *  nothing until the next click or selection. */
export interface FlowLights {
  /** What the hover lights, null while it lights nothing. */
  hovered(): Lit | null;
  /** What shows lit now. */
  shown(): Lit | null;
  hover(next: Lit | null): void;
  /** Keep `lit`, what a click lit, once the pointer leaves it. */
  pin(lit: Lit): void;
  /** Light nothing once the pointer leaves, until the next click or selection. */
  release(): void;
  /** Light open rule `id`'s card while no hover does and the pane holds no plan; null for none open. */
  selectRule(id: RuleId | null): void;
  /** Light `seat`'s whole plan, which the pane holds, over the open rule, while its card shows; null
   *  once it holds none. */
  selectPlan(seat: Seat | null): void;
  /** The flow, its plans or the links drawn changed: the selection's lighting is read again and a
   *  click's gives way to it. */
  reread(): void;
}

/** Whether `lit` is of the rule or the plan the selection lights. */
function litOf(lit: Lit, rule: RuleId | null, plan: Seat | null): boolean {
  return plan !== null
    ? lit.target.kind === 'plan' && lit.target.seat === plan
    : lit.target.kind === 'rule' && lit.target.rule === rule;
}

export function createFlowLights(deps: FlowLightsDeps): FlowLights {
  let hovered: Lit | null = null;
  let rule: RuleId | null = null;
  let plan: Seat | null = null;
  let selectedLit: Lit | null = null;
  let pinned: Lit | null = null;
  let released = false;
  let shown: Lit | null = null;
  const read = (): Lit | null => {
    const context = deps.context();
    if (context === null) return null;
    // A plan without a card lights nothing, until its card shows.
    if (plan !== null) return context.plans.has(plan) ? planLit(context.plans, plan, null) : null;
    return rule !== null && context.flow.cards.has(rule) ? cardLit(context, rule) : null;
  };
  const apply = (): void => {
    const next = hovered ?? (released ? null : (pinned ?? selectedLit));
    if (next === shown) return;
    shown = next;
    deps.show(next);
  };
  /** The selection changed: a click's lighting stays only while it is of the new selection. */
  const selected = (): void => {
    selectedLit = read();
    if (pinned !== null && !litOf(pinned, rule, plan)) pinned = null;
    released = false;
    apply();
  };
  return {
    hovered: () => hovered,
    shown: () => shown,
    hover(next) {
      if (hovered?.key === next?.key) return;
      hovered = next;
      apply();
      deps.hovered(next?.target ?? null);
    },
    pin(lit) {
      pinned = lit;
      released = false;
      apply();
    },
    release() {
      pinned = null;
      released = true;
      apply();
    },
    selectRule(id) {
      if (id === rule) return;
      rule = id;
      selected();
    },
    selectPlan(seat) {
      if (seat === plan) return;
      plan = seat;
      selected();
    },
    reread() {
      selectedLit = read();
      pinned = null;
      apply();
    },
  };
}

export interface HoverDeps {
  readonly canvas: HTMLElement;
  readonly scroll: HTMLElement;
  readonly spot: OverviewSpot;
  /** The cards are bars of the overview, which the spot stands for. */
  readonly overview: () => boolean;
  /** A plan card is one line, which stands for its whole plan. */
  readonly compact: () => boolean;
  readonly grid: () => FlowGrid | null;
  readonly band: () => PlanBand | null;
  readonly context: () => LitContext | null;
  /** The rule whose card holds `node`. */
  readonly ruleAt: (node: Element) => RuleId | undefined;
  readonly light: (lit: Lit | null) => void;
  /** A click lit `lit`, or for null fell on the empty board. */
  readonly clicked: (lit: Lit | null) => void;
  /** Whether the pointer of `event` may light what it rests on: not before it moved in the view. */
  readonly awake: (event: PointerEvent) => boolean;
}

/** The empty board under a click: the scrolled view, the canvas or a column's separator line. */
function onEmptyBoard(node: Element, deps: Pick<HoverDeps, 'canvas' | 'scroll'>): boolean {
  return node === deps.scroll || node === deps.canvas || node.closest('.editor-flow__separators') !== null;
}

/** Light what the pointer rests on: the element under it, or at the overview the bar the spot follows;
 *  a click keeps what it lit. */
export function watchHover(deps: HoverDeps): void {
  const litAt = (node: Element): Lit | null => {
    const context = deps.context();
    if (context === null) return null;
    const plan = planTargetAt(node);
    if (plan !== null) return planLit(context.plans, plan.seat, deps.compact() ? null : plan.ref);
    const id = deps.ruleAt(node);
    return id === undefined ? null : ruleLit(context, id, node);
  };
  /** Whether the last pointer event might light, so the move that wakes the view lights what it is on. */
  let wasAwake = true;
  const awake = (event: PointerEvent): { readonly now: boolean; readonly woke: boolean } => {
    const now = deps.awake(event);
    const woke = now && !wasAwake;
    wasAwake = now;
    return { now, woke };
  };
  deps.canvas.addEventListener('pointerover', (event) => {
    if (!deps.overview() && event.target instanceof Element && awake(event).now)
      deps.light(litAt(event.target));
  });
  deps.scroll.addEventListener('pointermove', (event) => {
    const grid = deps.grid();
    const context = deps.context();
    const { now, woke } = awake(event);
    if (!now) return;
    if (!deps.overview()) {
      if (woke && event.target instanceof Element) deps.light(litAt(event.target));
      return;
    }
    if (grid === null || context === null) return;
    const target = deps.spot.follow(event, grid, deps.band());
    if (target === null) deps.light(null);
    else if (target.kind === 'plan') deps.light(planLit(context.plans, target.seat, null));
    else deps.light(ruleLit(context, target.rule, deps.spot.element));
  });
  // After the click opened what it fell on, which the gestures answer on the canvas. The overview lights
  // on a hover alone, and the second click of a double click is the double click's.
  deps.scroll.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || deps.overview() || event.detail >= 2) return;
    const lit = onEmptyBoard(event.target, deps) ? null : litAt(event.target);
    if (lit !== null || onEmptyBoard(event.target, deps)) deps.clicked(lit);
  });
  deps.canvas.addEventListener('pointerleave', () => {
    deps.spot.hide();
    deps.light(null);
  });
}
