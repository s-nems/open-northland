import type { Seat } from '@open-northland/data';
import type { FlowCard, FlowHub, FlowLink, FlowStub, ShortForm } from '@open-northland/editor/rules';
import type { RuleId, TributeId } from '@open-northland/map-format';
import { button, element, setStyleVar, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { countText, formatMessage } from '../../../../i18n/index.js';
import type { RuleRowView } from '../../../reading/reading.js';
import { lineGlyph } from '../../../shell/glyphs.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { RuleListSource } from '../list/list.js';
import { ruleTags, shortView } from '../list/rows.js';
import { backSlots, capMarks, cardRect, type FlowGrid, type GridPlace } from './layout.js';
import { linkGlyph } from './link-glyph.js';

/** The tribute chips a card shows before it counts the rest, an editor design value. */
const TRIBUTES_SHOWN = 3;

export const FLOW_GLYPH = {
  /* A ring closing on its own arrow. */
  loopOn: lineGlyph('<path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4"/>'),
  /* The same ring struck through. */
  loopOff: lineGlyph('<path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4M5 19 19 5"/>'),
} as const;

/** What a card reads beyond the flow itself. */
export interface CardSource extends Pick<RuleListSource, 'seatChip'> {
  readonly words: EditorMessages['rules'];
  /** The language tag a count's plural is chosen in. */
  readonly tag: string;
  /** „#12 „Fala 2”” */
  title(id: RuleId): string;
  /** „gracz 2 (czerwony)” */
  seatText(seat: Seat): string;
  /** A tribute's slot, which its chip shows, and its name: „„Okup””, or „nr 3” without one. */
  tribute(id: TributeId): { readonly slot: string; readonly name: string };
}

/** What one card shows: its grid and place in it, the flow's facts, the row's facts, its short form and
 *  the stubs of its links drawn as stub pairs. */
export interface CardFacts {
  readonly grid: FlowGrid;
  readonly place: GridPlace;
  readonly card: FlowCard;
  readonly row: RuleRowView;
  readonly short: ShortForm;
  readonly stubs: readonly FlowStub[];
}

/** The hub of a card's count badge as its `data-hub` carries it. */
export const hubKey = (hub: FlowHub): string => `${hub.kind} ${hub.direction}`;

/** The links of each stub element, which a hover lights together with the stubs at their other ends. */
const stubLinks = new WeakMap<Element, readonly FlowLink[]>();
export const linksOfStub = (stub: Element): readonly FlowLink[] => stubLinks.get(stub) ?? [];

/** A rule's card at its grid's level. A full card shows its number, name, seats and tags on its first
 *  line, what it waits for on the second and what it does on the third, ending in its loops, its counts
 *  of bundled links and its tributes; a compact card its number, name, seats, loops and counts on one
 *  line. Its stubs stand on its edges, out on the right and in on the left, or at its line's ends. */
export function flowCardView(source: CardSource, facts: CardFacts): HTMLButtonElement {
  const { words } = source;
  const { card, row, grid } = facts;
  const compact = grid.level !== 'full';
  const node = button('editor-flow__card');
  node.dataset.rule = card.rule;
  if (row.skipped) node.dataset.skipped = '';
  const rect = cardRect(grid, facts.place);
  node.style.left = `${rect.x}px`;
  node.style.top = `${rect.y}px`;
  node.style.width = `${rect.w}px`;
  node.style.height = `${rect.h}px`;

  const head = element('span', 'editor-flow__head');
  const number = element('span', 'editor-rules__number');
  write(number, String(row.number));
  head.append(number);
  const name = element('b', 'editor-rules__name');
  if (row.label !== undefined) write(name, row.label);
  head.append(name);
  for (const seat of card.seats) {
    const dot = element('i', 'editor-flow__seat');
    const colours = source.seatChip(seat);
    if (colours !== undefined) setStyleVar(dot, '--editor-seat', colours.fill);
    head.append(dot);
  }

  const marks = compact ? head : element('span', 'editor-flow__foot');
  if (card.switchesItselfOn) marks.append(markOf(FLOW_GLYPH.loopOn, words.flow.loopOn));
  if (card.switchesItselfOff) marks.append(markOf(FLOW_GLYPH.loopOff, words.flow.loopOff));
  if (card.planSwitchers.length > 0) marks.append(planMark(source, card.planSwitchers));
  for (const hub of card.hubs) marks.append(hubView(source, hub));
  if (compact) {
    setTip(node, source.title(card.rule));
    node.append(head);
    // Its line's ends stand for its edges: the stub of the links in first, of those out last.
    for (const direction of ['in', 'out'] as const) {
      const stubs = facts.stubs.filter((stub) => stub.direction === direction);
      const [only] = stubs;
      if (only === undefined) continue;
      const stub = stubs.length === 1 ? stubView(source, only) : foldView(source, stubs);
      if (direction === 'in') head.prepend(stub);
      else head.append(stub);
    }
    return node;
  }
  // The column says whether a rule is on at the start.
  head.append(ruleTags(words.list, { ...row, offAtStart: false }, source.tag));
  const tributes = card.tributes.slice(0, TRIBUTES_SHOWN);
  for (const { tribute, role } of tributes) {
    const chip = element('span', 'editor-flow__tribute', THING_GLYPH.tribute);
    chip.dataset.tribute = tribute;
    chip.dataset.role = role;
    const { slot, name: tributeName } = source.tribute(tribute);
    chip.append(slot);
    setTip(
      chip,
      formatMessage(role === 'opens' ? words.flow.opensTribute : words.flow.paidTribute, {
        name: tributeName,
      }),
    );
    marks.append(chip);
  }
  const unshown = card.tributes.length - tributes.length;
  if (unshown > 0) {
    const more = element('small', 'editor-rules__more');
    write(more, formatMessage(words.list.more, { count: unshown }));
    marks.append(more);
  }
  node.append(head, shortView(words.list, source, facts.short), marks);

  const slots = backSlots(grid.metrics);
  for (const direction of ['out', 'in'] as const) {
    const { shown, folded } = capMarks(
      facts.stubs.filter((stub) => stub.direction === direction),
      slots.length,
    );
    const placed = shown.map((stub) => stubView(source, stub));
    if (folded.length > 0) placed.push(foldView(source, folded));
    placed.forEach((stub, at) => {
      stub.classList.add('editor-flow__back--edge', `editor-flow__back--${direction}`);
      stub.style.top = `${slots[at] ?? 0}px`;
      node.append(stub);
    });
  }
  return node;
}

function markOf(glyph: string, tip: string, className = 'editor-flow__loop'): HTMLElement {
  const span = element('span', className, glyph);
  span.setAttribute('role', 'img');
  span.setAttribute('aria-label', tip);
  setTip(span, tip);
  return span;
}

/** The mark of a rule a computer plan's task switches on, which no arrow draws: the plan's short arrow,
 *  its seats in the tip. */
function planMark(source: CardSource, seats: readonly Seat[]): HTMLElement {
  const names = seats.map((seat) => source.seatText(seat)).join(source.words.vocabulary.values.list);
  const mark = markOf(linkGlyph('plan'), formatMessage(source.words.flow.planOn, { seats: names }));
  mark.dataset.kind = 'plan';
  return mark;
}

/** The count of a card's bundled links of one kind and direction, drawn in its kind's line. */
function hubView(source: CardSource, hub: FlowHub): HTMLElement {
  const badge = element('span', 'editor-flow__hub', linkGlyph(hub.kind));
  badge.dataset.hub = hubKey(hub);
  badge.dataset.kind = hub.kind;
  badge.append(String(hub.count));
  setTip(badge, countText(source.words.flow.hubTips[hub.kind][hub.direction], hub.count, source.tag));
  return badge;
}

/** „włącza #3 „Fala”, #7” */
const stubTip = (source: CardSource, stub: FlowStub): string =>
  formatMessage(source.words.flow.stubs[stub.kind][stub.direction], {
    rules: stub.links.map((link) => source.title(stub.direction === 'out' ? link.to : link.from)).join(', '),
  });

/** One end of the links of a stub pair: a short arrow in their kind's line and colour. */
function stubView(source: CardSource, stub: FlowStub): HTMLElement {
  const mark = markOf(linkGlyph(stub.kind), stubTip(source, stub), 'editor-flow__back');
  mark.dataset.kind = stub.kind;
  mark.dataset.stub = `${stub.direction} ${stub.kind}`;
  stubLinks.set(mark, stub.links);
  return mark;
}

/** The stubs past an edge's room as one mark with the count of their links, their tips in its own. */
function foldView(source: CardSource, stubs: readonly FlowStub[]): HTMLElement {
  const [first] = stubs;
  const same = first !== undefined && stubs.every((stub) => stub.kind === first.kind);
  const kind = same ? first.kind : 'on';
  const links = stubs.flatMap((stub) => stub.links);
  const mark = markOf(
    linkGlyph(kind),
    stubs.map((stub) => stubTip(source, stub)).join('\n'),
    'editor-flow__back editor-flow__back--fold',
  );
  if (same) mark.dataset.kind = kind;
  mark.dataset.stub = `${first?.direction ?? 'out'} fold`;
  mark.append(String(links.length));
  stubLinks.set(mark, links);
  return mark;
}
