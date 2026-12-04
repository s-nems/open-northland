import type { SubMapId } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { commitScriptEdit, ruleStep } from '@open-northland/editor/rules';
import { GROUND_FACT, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../../editor/test/fixtures/map.js';
import { livePlacement } from '../../../src/editor/agent/live-placement.js';
import type { PlacementWorld } from '../../../src/editor/agent/placement.js';
import type { ScopeWorlds } from '../../../src/editor/agent/scope-worlds.js';
import type { AgentViewSource, PlacedWorld } from '../../../src/editor/agent/view.js';
import { worldDocumentsOf } from '../../../src/editor/view/world/documents.js';

const SIZE = 16;
const OPEN = GROUND_FACT.walk | GROUND_FACT.build;
/** The node each fixture world marks; a world built from the edited documents lets settlers walk it. */
const MARKED = { hx: 4, hy: 6 } as const;
const SUB_MAP = 's1' as SubMapId;

/** An open world but for {@link MARKED}, which walks only when `walks`. */
function worldOf(walks: boolean): PlacementWorld {
  const ground = new Uint8Array(SIZE * SIZE).fill(OPEN);
  ground[MARKED.hy * SIZE + MARKED.hx] = walks ? OPEN : 0;
  const hexes: NodeFactsAnswer = {
    width: SIZE,
    height: SIZE,
    facts: new Uint8Array(SIZE * SIZE).fill(NODE_FACT.walk | NODE_FACT.build),
    taken: new Uint32Array(0),
    takerEntities: new Int32Array(0),
    takerLandscapes: new Int32Array(0),
    ground,
  };
  return { hexes, snapshot: { tick: 0, entities: [], events: [] }, groundEdges: new Uint8Array(SIZE * SIZE) };
}

/** Drops the first unit of the main map, as a write of the agent's would. */
function dropUnit(model: MapModel, history: ReturnType<typeof createHistory>): void {
  const base = model.main.script;
  const script = { ...base, units: base.units.slice(1) };
  commitScriptEdit(model, history, {
    base,
    script,
    step: ruleStep('agent', { note: 'drop' }),
    parts: ['units'],
  });
}

function relabelFirstRule(model: MapModel, history: ReturnType<typeof createHistory>): void {
  const base = model.main.script;
  const folders = base.folders.map((folder, at) =>
    at === 0 ? { ...folder, rules: folder.rules.map((rule) => ({ ...rule, label: 'Relabelled' })) } : folder,
  );
  commitScriptEdit(model, history, {
    base,
    script: { ...base, folders },
    step: ruleStep('agent', {}),
    parts: ['rules'],
  });
}

interface Fixture {
  readonly model: MapModel;
  readonly history: ReturnType<typeof createHistory>;
  /** The world the view holds as its newest. */
  newest: PlacedWorld;
  /** What settling the view does: builds the world of the documents unless the test holds it back. */
  settle: () => void;
  busy: string | null;
  /** What the worlds of the scopes no view shows answer. */
  offView: PlacedWorld | null;
  readonly scopes: ScopeWorlds<object> & {
    readonly asked: (SubMapId | null)[];
    readonly released: (SubMapId | null)[];
  };
  readonly placement: ReturnType<typeof livePlacement>;
}

function fixture(): Fixture {
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const asked: (SubMapId | null)[] = [];
  const released: (SubMapId | null)[] = [];
  const scopes = {
    asked,
    released,
    current: async (scope: SubMapId | null) => {
      asked.push(scope);
      return state.offView;
    },
    release: (scope: SubMapId | null) => released.push(scope),
    dispose: () => undefined,
  };
  const state: Fixture = {
    model,
    history,
    newest: { world: worldOf(false), documents: worldDocumentsOf(model, null) },
    settle: () => {
      state.newest = { world: worldOf(true), documents: worldDocumentsOf(model, null) };
    },
    busy: null,
    offView: null,
    scopes,
    placement: livePlacement({
      model,
      view: (): AgentViewSource<object> => ({
        scope: null,
        content: {},
        visible: () => null,
        selected: () => [],
        held: () => null,
        newestWorld: () => state.newest,
      }),
      settled: async () => state.settle(),
      busy: () => state.busy,
      scopes,
      footprint: () => null,
      houseOf: () => undefined,
      sails: () => false,
    }),
  };
  return state;
}

const walksMarked = async (state: Fixture, scope: SubMapId | null = null): Promise<boolean | null> => {
  const ground = await state.placement.ground(scope);
  return ground === null ? null : ground.bare.walks(MARKED.hx, MARKED.hy);
};

describe('the agent placement on the worlds the page builds', () => {
  it('reads the view world once the view settled, the same ground while the documents stand', async () => {
    const state = fixture();
    state.settle = () => undefined;
    expect(await walksMarked(state)).toBe(false);
    const first = await state.placement.ground(null);
    // A change of the rules alone builds no other world.
    relabelFirstRule(state.model, state.history);
    expect(await state.placement.ground(null)).toBe(first);
    expect(state.scopes.released).toContain(null);
  });

  it('waits for the world of an edit before it reads the ground again', async () => {
    const state = fixture();
    const build = state.settle;
    state.settle = () => undefined;
    expect(await walksMarked(state)).toBe(false);
    dropUnit(state.model, state.history);
    state.settle = build;
    expect(await walksMarked(state)).toBe(true);
  });

  it('never reads a world that lags the documents', async () => {
    const state = fixture();
    state.settle = () => undefined;
    dropUnit(state.model, state.history);
    expect(await walksMarked(state)).toBeNull();
    expect(state.placement.unavailable).toMatch(/^The ground of scope main is being rebuilt after an edit/);
  });

  it('waits while the player holds an edit open, then reads the world it asked for', async () => {
    vi.useFakeTimers();
    try {
      const state = fixture();
      const build = state.settle;
      state.settle = () => undefined;
      dropUnit(state.model, state.history);
      state.busy = 'an edit';
      const ground = walksMarked(state);
      await vi.advanceTimersByTimeAsync(BUSY_TICKS);
      state.busy = null;
      state.settle = build;
      await vi.runAllTimersAsync();
      expect(await ground).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds a scope the view does not show off the view, or says to open it', async () => {
    const state = fixture();
    expect(await walksMarked(state, SUB_MAP)).toBeNull();
    expect(state.scopes.asked).toEqual([SUB_MAP]);
    expect(state.placement.unavailable).toBe(
      'The editor could not build the ground of scope s1 as it stands. Ask the player to open that scope in the editor.',
    );
    state.offView = { world: worldOf(true), documents: worldDocumentsOf(state.model, SUB_MAP) };
    expect(await walksMarked(state, SUB_MAP)).toBe(true);
  });
});

/** A few looks of a waiting call, short of its whole wait. */
const BUSY_TICKS = 300;
