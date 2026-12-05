import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  type FlowCard,
  type FlowLink,
  type FlowLinkKind,
  flowNeighbourhood,
  type RuleFlow,
} from '../../../src/rules/index.js';

function link(from: RuleId, to: RuleId, kind: FlowLinkKind = 'on', marks: Partial<FlowLink> = {}): FlowLink {
  return { from, to, kind, skipped: false, back: false, bundledAtFrom: false, bundledAtTo: false, ...marks };
}

function card(rule: RuleId, column: number): FlowCard {
  return {
    rule,
    column,
    entry: column === 0 ? 'start' : 'switched',
    switchesItselfOn: false,
    switchesItselfOff: false,
    planSwitchers: [],
    hubs: [{ kind: 'on', direction: 'out', count: 9 }],
    tributes: [],
    seats: [],
    places: [],
    groups: [],
    visible: false,
    objective: undefined,
    repeat: false,
    skip: false,
  };
}

function flowOf(steps: readonly RuleId[][], never: readonly RuleId[], links: readonly FlowLink[]): RuleFlow {
  const cards = new Map<RuleId, FlowCard>();
  steps.forEach((column, at) => {
    for (const id of column) cards.set(id, card(id, at));
  });
  for (const id of never) cards.set(id, card(id, steps.length));
  return { steps, never, links, cards };
}

describe("a rule's neighbourhood", () => {
  // r1 -> r2 -> r3 -> r4 in a chain; r5 waits for r3; r6 never comes into play and r2 switches it off.
  const chain = flowOf(
    [['r1'], ['r2'], ['r3'], ['r4', 'r5']],
    ['r6', 'r7'],
    [
      link('r1', 'r2'),
      link('r2', 'r3'),
      link('r3', 'r4'),
      link('r3', 'r5', 'waits'),
      link('r2', 'r6', 'off'),
    ],
  );

  it('holds the rules within two links either way, in their columns closed up', () => {
    const found = flowNeighbourhood(chain, 'r3');
    expect(found.flow.steps).toEqual([['r1'], ['r2'], ['r3'], ['r4', 'r5']]);
    expect(found.flow.never).toEqual(['r6']);
    expect(found.flow.cards.get('r6')?.column).toBe(4);
    expect(found.leftOut).toBe(0);
    expect(found.startKept).toBe(true);

    const end = flowNeighbourhood(chain, 'r4');
    // r1 and r6 are three links away; the first column, which held r1 alone, goes.
    expect(end.flow.steps).toEqual([['r2'], ['r3'], ['r4', 'r5']]);
    expect(end.flow.never).toEqual([]);
    expect(end.startKept).toBe(false);
    expect(end.flow.cards.get('r2')?.column).toBe(0);
    expect(end.flow.links.map((each) => `${each.from}${each.to}`)).toEqual(['r2r3', 'r3r4', 'r3r5']);
  });

  it('draws bundled links as lines and leaves their counts off the cards', () => {
    const bundled = flowOf([['r1'], ['r2']], [], [link('r1', 'r2', 'on', { bundledAtFrom: true })]);
    const found = flowNeighbourhood(bundled, 'r1');
    expect(found.flow.links).toEqual([link('r1', 'r2')]);
    expect(found.flow.cards.get('r1')?.hubs).toEqual([]);
  });

  it('keeps the nearest rules of a hub and counts the rest', () => {
    const spokes = Array.from({ length: 100 }, (_, at): RuleId => `r${100 + at}`);
    const hub = flowOf(
      [['r1'], spokes],
      ['r500'],
      [
        ...spokes.map((spoke) => link('r1', spoke, 'on', { bundledAtFrom: true })),
        link('r500', 'r199', 'shown'),
      ],
    );
    const found = flowNeighbourhood(hub, 'r1', 10);
    expect(found.flow.steps).toEqual([['r1'], spokes.slice(0, 9)]);
    // 100 spokes one link away and r500 two links away: 92 past the 10 shown.
    expect(found.leftOut).toBe(92);
    expect(flowNeighbourhood(hub, 'r500', 10).flow.steps).toEqual([['r1'], ['r199']]);
  });
});
