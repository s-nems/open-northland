import { describe, expect, it } from 'vitest';
import { Position } from '../../src/components/index.js';
import {
  diffDigestInputs,
  type Entity,
  FOG_MODE,
  fx,
  Simulation,
  type SyncDigestInputs,
} from '../../src/index.js';
import { positionOfNode } from '../../src/nav/halfcell.js';
import { testContent } from '../fixtures/content.js';
import { grassCellMap } from '../fixtures/terrain.js';

/**
 * Two clients' digest inputs at one tick, diffed, name the first entity and component that differ: the
 * step past "the relay says tick N disagrees in the movement domain".
 */

const SEED = 3;
const MAP_CELLS = 12;
const VIKING = 1;
const IDLE_JOB = 0;
const P0 = 0;
/** Ticks stepped before the compared one, past the settler's first vision rebuild. */
const WARMUP_TICKS = 3;
/** The perturbed run's marker x, in whole visual cells. */
const PERTURBED_X = 5;

interface CapturedRun {
  readonly sim: Simulation;
  /** An inert entity holding only a `Position`, written once per tick by the test. */
  readonly marker: Entity;
}

/** A fogged world with one settler and a marker, capturing digest inputs, warmed up. */
function capturedRun(): CapturedRun {
  const sim = new Simulation({ seed: SEED, content: testContent(), map: grassCellMap(MAP_CELLS, MAP_CELLS) });
  sim.setSyncDigest(true, { captureInputs: true });
  sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: IDLE_JOB, x: 8, y: 8, tribe: VIKING, owner: P0 });
  const marker = sim.world.create();
  sim.world.add(marker, Position, positionOfNode(0, 0));
  sim.run(WARMUP_TICKS);
  return { sim, marker };
}

/** Step one tick, running `touch` inside it after the first system so the digest folds its writes. */
function stepTouching(sim: Simulation, touch: () => void): SyncDigestInputs {
  let touched = false;
  sim.setInstrument((_, run) => {
    run();
    if (touched) return;
    touched = true;
    touch();
  });
  sim.step();
  sim.setInstrument(null);
  const inputs = sim.syncDigestInputs();
  if (inputs === null) throw new Error('the sim captured no digest inputs');
  return inputs;
}

/** Step one tick acquiring the marker's `Position` through `World.mut`; `perturb` also changes it. */
function stepWritingMarker({ sim, marker }: CapturedRun, perturb: boolean): SyncDigestInputs {
  return stepTouching(sim, () => {
    const position = sim.world.mut(marker, Position);
    if (perturb) position.x = fx.fromInt(PERTURBED_X);
  });
}

describe('diffDigestInputs', () => {
  it('names the component, entity and domain of a changed value', () => {
    const a = capturedRun();
    const b = capturedRun();
    const difference = diffDigestInputs(stepWritingMarker(a, false), stepWritingMarker(b, true));
    expect(difference).toEqual({
      kind: 'component',
      domain: 'movement',
      component: Position.name,
      entity: a.marker,
      detail: 'word',
    });
  });

  it('names the first entity out of order when both sides touch the same entities in another order', () => {
    const touchedInOrder = (
      swapped: boolean,
    ): { readonly inputs: SyncDigestInputs; readonly marker: Entity } => {
      const { sim, marker } = capturedRun();
      const second = sim.world.create();
      sim.world.add(second, Position, positionOfNode(0, 0));
      const order = swapped ? [second, marker] : [marker, second];
      const inputs = stepTouching(sim, () => {
        for (const entity of order) sim.world.mut(entity, Position);
      });
      return { inputs, marker };
    };
    const a = touchedInOrder(false);
    const b = touchedInOrder(true);
    expect(diffDigestInputs(a.inputs, b.inputs)).toEqual({
      kind: 'component',
      domain: 'movement',
      component: Position.name,
      entity: a.marker,
      detail: 'order',
    });
  });
});
