import { TICKS_PER_SECOND, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import type { UnitPanelModel } from '../../../src/hud/details-panel/index.js';
import { createPanelRebuildGate } from '../../../src/hud/details-panel/rebuild-gate.js';

const SCREEN = { width: 1600, height: 1200 };

/** A group of `ids` whose members stand at `pct` health: another `pct` is a value change, other ids a
 *  structural one. */
function group(pct: number, ids: readonly number[] = [1, 2]): UnitPanelModel {
  return {
    kind: 'group',
    title: '',
    members: ids.map((id) => ({
      id,
      look: 'settler',
      kind: 'k',
      name: '',
      kindLabel: '',
      healthPct: pct,
      hungerPct: pct,
      carriesMead: false,
    })),
    scopes: [],
    orders: true,
  };
}
/** The gate's own throttle: a value rebuild is refused until this much wall clock has passed. */
const VALUE_GAP_MS = 250;
/** Ticks after a panel command in which the gate re-derives every new snapshot and answer. */
const COMMAND_ECHO_TICKS = TICKS_PER_SECOND * 2;
/** The tick the scripted panel command is issued on. */
const COMMAND_TICK = 10;

/** A gate over a scripted model and a hand-cranked clock: `derive` answers with the model the test set,
 *  and each frame gets a fresh snapshot object unless the case is about snapshot identity. */
function gateOver(model: UnitPanelModel) {
  let current = model;
  let derives = 0;
  let clock = 1000;
  let answers = 0;
  const gate = createPanelRebuildGate({
    derive: () => {
      derives++;
      return current;
    },
    now: () => clock,
    answersVersion: () => answers,
  });
  return {
    gate,
    /** A read the model takes answers anew. */
    land: (next: UnitPanelModel): void => {
      current = next;
      answers++;
    },
    show: (next: UnitPanelModel): void => {
      current = next;
    },
    advance: (ms: number): void => {
      clock += ms;
    },
    derives: (): number => derives,
    /** Decide and report the rebuild back, the way the panel drives it. */
    frame: (snapshot: WorldSnapshot = snapshotOf([]), force = false) => {
      const decision = gate.decide(snapshot, SCREEN, force);
      if (decision !== null) gate.rebuilt();
      return decision;
    },
  };
}

describe('details panel rebuild gate', () => {
  it('derives once per snapshot and rebuilds the first frame', () => {
    const g = gateOver({ kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true });
    const snapshot = snapshotOf([]);

    expect(g.frame(snapshot)).toEqual({
      model: { kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true },
      structural: true,
    });
    expect(g.frame(snapshot)).toBeNull();
    expect(g.frame(snapshot)).toBeNull();
    expect(g.derives()).toBe(1);
  });

  it('re-derives for a new snapshot object under the same tick once the throttle allows', () => {
    const g = gateOver(group(2));
    g.frame(snapshotOf([]));
    g.advance(VALUE_GAP_MS);
    g.frame(snapshotOf([]));

    expect(g.derives()).toBe(2);
  });

  it('derives nothing between throttled checks, however many snapshots arrive', () => {
    const g = gateOver(group(2));
    g.frame();
    for (let frame = 0; frame < 10; frame++) g.frame();
    expect(g.derives()).toBe(1);

    // A check that finds the model unchanged opens a window of its own.
    g.advance(VALUE_GAP_MS);
    expect(g.frame()).toBeNull();
    g.frame();
    expect(g.derives()).toBe(2);
  });

  it('keeps the throttle after an answer lands that changes nothing', () => {
    const g = gateOver(group(2));
    g.frame(snapshotOf([]), true);
    g.land(group(2));
    expect(g.frame()).toBeNull();
    const after = g.derives();
    for (let frame = 0; frame < 10; frame++) g.frame();
    expect(g.derives()).toBe(after);
  });

  it('derives nothing for an answer landing on a later snapshot inside the window', () => {
    const g = gateOver(group(2));
    g.frame(snapshotOf([]), true);
    g.land(group(3));
    for (let frame = 0; frame < 10; frame++) g.frame();
    expect(g.derives()).toBe(1);

    g.advance(VALUE_GAP_MS);
    expect(g.frame()).toEqual({ model: group(3), structural: false });
  });

  it('rebuilds a changed selection immediately, values only at the throttle', () => {
    const g = gateOver(group(2));
    g.frame();

    g.show(group(3));
    expect(g.frame()).toBeNull();

    g.advance(VALUE_GAP_MS);
    expect(g.frame()).toEqual({ model: group(3), structural: false });

    g.show({ kind: 'signpost', entityId: 4, postCount: 1, stock: [], canDemolish: true });
    expect(g.frame(snapshotOf([]), true)).toEqual({
      model: { kind: 'signpost', entityId: 4, postCount: 1, stock: [], canDemolish: true },
      structural: true,
    });
  });

  it('treats another member list as a structural change of a group', () => {
    const g = gateOver(group(2));
    g.frame();

    g.show(group(2, [1, 3]));
    g.advance(VALUE_GAP_MS);
    expect(g.frame()).toEqual({ model: group(2, [1, 3]), structural: true });
  });

  it('treats another entity of the same kind as a structural change', () => {
    const g = gateOver({ kind: 'signpost', entityId: 4, postCount: 1, stock: [], canDemolish: true });
    g.frame();

    g.show({ kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true });
    g.advance(VALUE_GAP_MS);
    expect(g.frame()).toEqual({
      model: { kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true },
      structural: true,
    });
  });

  it('retries a throttled value change on a later frame instead of dropping it', () => {
    const g = gateOver(group(2));
    g.frame();
    g.show(group(3));
    expect(g.frame()).toBeNull();

    g.advance(VALUE_GAP_MS);
    expect(g.frame()).not.toBeNull();
  });

  it('throttles from the last rebuild, including one the panel made on its own', () => {
    const g = gateOver(group(2));
    g.frame();
    g.advance(VALUE_GAP_MS);
    // A hover or stock-tab press re-bakes the current model without consulting the gate.
    g.gate.rebuilt();

    g.show(group(3));
    expect(g.frame()).toBeNull();
  });

  it("fills in a new selection's landed answers at once, under the snapshot it was baked from", () => {
    const g = gateOver(group(2));
    const snapshot = snapshotOf([]);
    g.frame(snapshot);
    g.land(group(3));
    expect(g.frame(snapshot)).toEqual({ model: group(3), structural: false });
    // A value change the next snapshot brings keeps the throttle.
    g.show(group(4));
    expect(g.frame(snapshotOf([]))).toBeNull();
  });

  it('re-anchors on a resize, at the same throttle as a value change', () => {
    const g = gateOver({ kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true });
    const snapshot = snapshotOf([]);
    const small = { width: 1280, height: 720 };
    g.frame(snapshot);

    expect(g.gate.decide(snapshot, small, false)).toBeNull();

    g.advance(VALUE_GAP_MS);
    expect(g.gate.decide(snapshot, small, false)).toEqual({
      model: { kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true },
      structural: false,
    });
  });

  it("shows a panel command's effect as soon as its snapshot or answer lands, then throttles again", () => {
    const g = gateOver(group(2));
    const at = (tick: number): WorldSnapshot => ({ ...snapshotOf([]), tick });
    g.frame(at(COMMAND_TICK));
    g.gate.commanded(COMMAND_TICK);

    // The command's tick lands, the read it changes still on its way.
    expect(g.frame(at(COMMAND_TICK + 1))).toBeNull();
    g.land(group(3));
    expect(g.frame(at(COMMAND_TICK + 1))).toEqual({ model: group(3), structural: false });
    // Frames without a new snapshot or answer derive nothing.
    const snapshot = at(COMMAND_TICK + 2);
    g.frame(snapshot);
    const derives = g.derives();
    for (let frame = 0; frame < 10; frame++) g.frame(snapshot);
    expect(g.derives()).toBe(derives);

    g.advance(VALUE_GAP_MS);
    g.show(group(4));
    expect(g.frame(at(COMMAND_TICK + COMMAND_ECHO_TICKS + 1))).not.toBeNull();
    g.show(group(5));
    expect(g.frame(at(COMMAND_TICK + COMMAND_ECHO_TICKS + 2))).toBeNull();
  });

  it('re-derives at once under the same snapshot when a command changes what the model reads', () => {
    const g = gateOver(group(2));
    const snapshot = snapshotOf([]);
    g.frame(snapshot);
    g.gate.commanded(snapshot.tick);
    g.show(group(3));
    expect(g.frame(snapshot)).toEqual({ model: group(3), structural: false });
  });

  it('forces a structural rebuild for a re-selection of the same entity', () => {
    const g = gateOver({ kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true });
    const snapshot = snapshotOf([]);
    g.frame(snapshot);

    expect(g.frame(snapshot, true)).toEqual({
      model: { kind: 'signpost', entityId: 7, postCount: 1, stock: [], canDemolish: true },
      structural: true,
    });
    // The forced pass re-derives rather than trusting the snapshot memo: the selection changed under it.
    expect(g.derives()).toBe(2);
  });
});
