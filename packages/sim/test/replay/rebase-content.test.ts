import { describe, expect, it } from 'vitest';
import {
  type Command,
  type LoggedCommand,
  rebaseContent,
  replay,
  Simulation,
  type TerrainMap,
} from '../../src/index.js';
import { placing } from '../fixtures/buildings.js';
import { withLooks } from '../fixtures/content/looks.js';
import { testContent } from '../fixtures/content.js';
import { grassNodeMap as grassMap } from '../fixtures/terrain.js';

/** The content the tests' houses resolve in: the one each simulation here runs. */
const content = testContent();

/**
 * Tests for `rebaseContent()` - the headless, self-verifiable half of the "Content hot-reload" DX win
 * (plan "Cross-cutting DX"). The app reads/watches a content file (Vite-HMR glue, render-side);
 * this validates the new raw blob and, if valid, REBASES the run onto it by replaying the command log
 * into a fresh sim built with the NEW content. Two oracles: (1) rebasing onto the SAME content
 * reproduces the run byte-for-byte (`hashState()` - inherited from `replay`); (2) rebasing onto
 * CHANGED content reaches a state the changed data dictates, NOT the old one.
 */

const HEADQUARTERS = 1;
const SAWMILL = 2;
const WOODCUTTER = 1;
const CARPENTER = 2;
const VIKING = 1;
/** A life pool the fixture HQ does not carry, so setting it is an observable balance edit. */
const HQ_HITPOINTS = 42;

/**
 * A RAW content blob (a plain object), the shape the app would read off disk and hand to
 * `rebaseContent`. A parsed `ContentSet` is plain JSON-serializable data, so a deep clone of the
 * test fixture IS a valid raw blob - re-parsing it is a no-op round-trip. `mutate` lets a test tweak
 * one balance param so the rebase's effect is observable.
 */
function rawContent(mutate?: (c: ReturnType<typeof testContent>) => void): unknown {
  const blob = structuredClone(testContent());
  mutate?.(blob);
  return withLooks(blob);
}

/** Drive a fresh sim through a scripted command schedule and return its log + per-tick hashes. */
function recordRun(
  seed: number,
  ticks: number,
  schedule: ReadonlyMap<number, readonly Command[]>,
  map?: TerrainMap,
): { log: LoggedCommand[]; hashes: string[] } {
  const sim = new Simulation({ seed, content: testContent(), ...(map !== undefined ? { map } : {}) });
  const hashes: string[] = [];
  for (let tick = 1; tick <= ticks; tick++) {
    for (const cmd of schedule.get(tick) ?? []) sim.enqueueSetup(cmd);
    sim.step();
    hashes.push(sim.hashState());
  }
  return { log: [...sim.commands.log], hashes };
}

describe('rebaseContent', () => {
  it('rebasing onto IDENTICAL content reproduces the run byte-for-byte', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 0, tribe: VIKING }]],
      [
        5,
        [
          { kind: 'placeBuilding', ...placing(content, SAWMILL, VIKING), x: 4, y: 0 },
          { kind: 'spawnSettler', jobType: CARPENTER, x: 4, y: 0, tribe: VIKING },
        ],
      ],
    ]);
    const { log, hashes } = recordRun(7, 60, schedule, grassMap(6, 1));
    const finalHash = hashes[hashes.length - 1];

    const result = rebaseContent(rawContent(), {
      seed: 7,
      map: grassMap(6, 1),
      log,
      untilTick: 60,
    });

    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.sim.tick).toBe(60);
    // The rebase's determinism oracle: same content + same log ⇒ the original run, bit-for-bit.
    expect(result.sim.hashState()).toBe(finalHash);
  });

  it('rebasing onto CHANGED content reaches a state the new data dictates, not the old', () => {
    // A finished HQ takes its life pool from its look (`hitpoints`, read at placeBuilding time). Setting it
    // is a balance edit whose effect is directly observable: the rebased run's placed HQ carries the NEW
    // pool, so its state at the same tick must DIFFER from the original.
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(7, 60, schedule, grassMap(6, 1));
    const originalFinal = hashes[hashes.length - 1];

    const tweaked = rebaseContent(
      rawContent((c) => {
        // A balance edit: a sturdier HQ.
        for (const look of c.buildingLooks) if (look.typeId === HEADQUARTERS) look.hitpoints = HQ_HITPOINTS;
      }),
      { seed: 7, map: grassMap(6, 1), log, untilTick: 60 },
    );

    expect(tweaked.kind).toBe('ok');
    if (tweaked.kind !== 'ok') return;
    expect(tweaked.sim.tick).toBe(60);
    // Different rules ⇒ a different reachable state at the same tick: the rebase actually applied.
    expect(tweaked.sim.hashState()).not.toBe(originalFinal);
    // And the new content is what the rebased sim now carries.
    expect(
      tweaked.content.buildingLooks[placing(tweaked.content, HEADQUARTERS, VIKING).look]?.hitpoints,
    ).toBe(HQ_HITPOINTS);
  });

  it('rebasing the CHANGED content back to the ORIGINAL content restores the original state', () => {
    // Round-trip: the changed rebase must actually produce a distinct state and carry the command log;
    // replaying that history under the original content then restores the original state.
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 0, tribe: VIKING }]],
      [3, [{ kind: 'spawnSettler', jobType: CARPENTER, x: 3, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(7, 80, schedule, grassMap(6, 1));
    const originalFinal = hashes[hashes.length - 1];

    const changed = rebaseContent(
      rawContent((c) => {
        const hq = c.buildings.find((b) => b.id === 'headquarters');
        if (hq !== undefined) hq.hitpoints = HQ_HITPOINTS;
      }),
      { seed: 7, map: grassMap(6, 1), log, untilTick: 80 },
    );
    expect(changed.kind).toBe('ok');
    if (changed.kind !== 'ok') return;
    expect(changed.sim.hashState()).not.toBe(originalFinal);

    const back = rebaseContent(rawContent(), {
      seed: 7,
      map: grassMap(6, 1),
      log: changed.sim.commands.log,
      untilTick: 80,
    });
    expect(back.kind).toBe('ok');
    if (back.kind !== 'ok') return;
    expect(back.sim.hashState()).toBe(originalFinal);
  });

  it('a rebased sim re-logs the command history, so a SECOND reload chains off the first', () => {
    // The documented hot-reload workflow is REPEATED: a designer edits, then edits AGAIN. For the
    // second `rebaseContent` to carry the run forward, the first rebase's sim must expose the SAME
    // command log it was rebased from - replay re-applies each command through CommandSystem, which
    // re-records it (commands.ts `record`), so `rebased.commands.log` reproduces the input log. If it
    // didn't, the next reload would replay an empty/partial log and silently drop the player's history
    // - a diff-empty correctness trap the workflow lives or dies on. This pins that chain.
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 0, tribe: VIKING }]],
      [5, [{ kind: 'spawnSettler', jobType: CARPENTER, x: 4, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(7, 60, schedule, grassMap(6, 1));
    const finalHash = hashes[hashes.length - 1];

    // First reload (a balance edit), rebased from the live run's log.
    const first = rebaseContent(
      rawContent((c) => {
        const sawmill = c.buildings.find((b) => b.id === 'sawmill');
        const recipe = sawmill?.recipes[0];
        if (recipe !== undefined) recipe.ticks = 11;
      }),
      { seed: 7, map: grassMap(6, 1), log, untilTick: 60 },
    );
    expect(first.kind).toBe('ok');
    if (first.kind !== 'ok') return;
    // The rebased sim must carry the WHOLE history forward - its log equals the input log byte-for-byte
    // (CommandSystem re-records each replayed command on the same apply tick).
    const rebasedLog = [...first.sim.commands.log];
    expect(rebasedLog).toEqual(log);

    // Second reload: edit AGAIN, rebasing off the FIRST rebased sim's log (the chain). Back to the
    // ORIGINAL rules ⇒ the original state, proving the history survived the first rebase intact.
    const second = rebaseContent(rawContent(), {
      seed: 7,
      map: grassMap(6, 1),
      log: rebasedLog,
      untilTick: 60,
    });
    expect(second.kind).toBe('ok');
    if (second.kind !== 'ok') return;
    expect(second.sim.tick).toBe(60);
    expect(second.sim.hashState()).toBe(finalHash);
  });

  it('returns a typed error on MALFORMED content (schema failure) - no sim is built', () => {
    const result = rebaseContent(
      rawContent((c) => {
        // Break the schema: a good's typeId must be a number.
        (c.goods[0] as unknown as { typeId: unknown }).typeId = 'not-a-number';
      }),
      { seed: 1, log: [] },
    );
    expect(result.kind).toBe('error');
    if (result.kind !== 'error') return;
    expect(result.message.length).toBeGreaterThan(0);
  });

  it('returns a typed error on a CROSS-REFERENCE failure (dangling id) - not a throw', () => {
    const result = rebaseContent(
      rawContent((c) => {
        // A building worker pointing at a job that doesn't exist trips validateCrossReferences.
        const hq = c.buildings.find((b) => b.id === 'headquarters');
        if (hq) hq.workers = [{ jobType: 9999, count: 1 }];
      }),
      { seed: 1, log: [] },
    );
    expect(result.kind).toBe('error');
    if (result.kind !== 'error') return;
    expect(result.message).toMatch(/unknown jobType 9999/);
  });

  it('a malformed reload does NOT disturb a live sim (the error path builds nothing)', () => {
    // A live run exists; a bad reload arrives. The original sim must keep working: rebaseContent
    // returns `error` and builds no sim at all, so the live sim's state is unchanged.
    const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(4, 1) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HEADQUARTERS, VIKING), x: 2, y: 0 });
    sim.run(10);
    const before = sim.hashState();

    const result = rebaseContent(
      rawContent((c) => {
        (c.goods[0] as unknown as { typeId: unknown }).typeId = 'broken';
      }),
      { seed: 5, map: grassMap(4, 1), log: [...sim.commands.log], untilTick: 10 },
    );
    expect(result.kind).toBe('error');
    // The live sim is untouched - same hash, still steppable.
    expect(sim.hashState()).toBe(before);
    sim.step();
    expect(sim.tick).toBe(11);
  });

  it('defaults untilTick to the last logged tick, like replay', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 2, y: 0 }]],
      [4, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);
    const { log } = recordRun(3, 20, schedule, grassMap(4, 1));

    const result = rebaseContent(rawContent(), { seed: 3, map: grassMap(4, 1), log });
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    // The last command applied at tick 4, so the default rebase lands at tick 4 (replay's default).
    expect(result.sim.tick).toBe(4);

    // Identical to an explicit replay to the same tick (rebaseContent IS replay + validation).
    const direct = replay({ content: testContent(), seed: 3, map: grassMap(4, 1), log, untilTick: 4 });
    const directHash = direct.hashState();
    const viaRebase = rebaseContent(rawContent(), { seed: 3, map: grassMap(4, 1), log });
    expect(viaRebase.kind).toBe('ok');
    if (viaRebase.kind !== 'ok') return;
    expect(viaRebase.sim.hashState()).toBe(directHash);
  });
});
