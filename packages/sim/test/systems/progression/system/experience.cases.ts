import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  Carrying,
  Felling,
  Position,
  Resource,
  removeCurrentAtomic,
  SettlerProgress,
} from '../../../../src/components/index.js';
import { fx, Simulation } from '../../../../src/index.js';
import {
  anchorOnlyFootprint,
  atomicSystem,
  grantWorkExperience,
  stampResourceFootprintData,
} from '../../../../src/systems/index.js';
import { testContent } from '../../../fixtures/content.js';
import { nextTickCtxOf } from '../../../fixtures/context.js';
import { settleStrokeCadence } from '../../../fixtures/strokes.js';
import { ctxOf, GENERAL_TRACK, makeSettler, WOOD, WOOD_TRACK, WOODCUTTER } from './support.js';

describe('grantWorkExperience - accrual on a completed work atomic', () => {
  it('trains the general and good-specific tracks together', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = makeSettler(sim, WOODCUTTER);
    grantWorkExperience(sim.world, ctxOf(sim), e, WOOD, 1);
    expect(sim.world.get(e, SettlerProgress).experience.get(WOOD_TRACK)).toBe(10); // specific factor 10
    expect(sim.world.get(e, SettlerProgress).experience.get(GENERAL_TRACK)).toBe(1);
    expect(sim.world.get(e, SettlerProgress).experience.size).toBe(2);
  });

  it('falls back to the general track when the good has no specific track', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = makeSettler(sim, WOODCUTTER);
    grantWorkExperience(sim.world, ctxOf(sim), e, 2 /* plank: no specific track */, 1);
    expect(sim.world.get(e, SettlerProgress).experience.get(GENERAL_TRACK)).toBe(1);
    expect(sim.world.get(e, SettlerProgress).experience.size).toBe(1);
  });

  it('scales with extracted units and skips a zero-unit swing (XP counts resources, not swings)', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = makeSettler(sim, WOODCUTTER);
    const ctx = ctxOf(sim);
    grantWorkExperience(sim.world, ctx, e, WOOD, 5); // five completed works at once
    grantWorkExperience(sim.world, ctx, e, WOOD, 0); // a stroke that frees nothing trains nothing
    expect(sim.world.get(e, SettlerProgress).experience.get(WOOD_TRACK)).toBe(50); // 5 units × factor 10
  });
});

describe('AtomicSystem grants XP on a completed harvest', () => {
  it('a woodcutter completing a wood unit accrues the wood specialization once', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = makeSettler(sim, WOODCUTTER);
    const strokes = sim.content.jobExperience.find((t) => t.typeId === WOOD_TRACK)?.baseRepeatCounter ?? 0;
    const resource = sim.world.create();
    sim.world.add(resource, Resource, { goodType: WOOD, remaining: 5, harvestAtomic: 24 });
    stampResourceFootprintData(sim.world, resource, anchorOnlyFootprint());
    // The chop is stroke-counted: the track's count of strokes, each run out with its cadence, the last
    // freeing the unit.
    for (let stroke = 0; stroke < strokes; stroke++) {
      expect(sim.world.has(e, Carrying)).toBe(false);
      addCurrentAtomic(sim.world, e, {
        atomicId: 24,
        duration: 1,
        effect: { kind: 'harvest', resource, goodType: WOOD },
        targetEntity: null,
        targetTile: null,
      });
      atomicSystem(sim.world, nextTickCtxOf(sim));
      settleStrokeCadence(sim, e);
    }
    expect(sim.world.get(e, Carrying)).toEqual({ goodType: WOOD, amount: 1 }); // harvest still happens
    expect(sim.world.get(e, SettlerProgress).experience.get(WOOD_TRACK)).toBe(10); // and trained the spec
  });

  it('a felling job trains once, on the stroke that drops the trunk, not by its yield', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = makeSettler(sim, WOODCUTTER);
    const strokes = sim.content.jobExperience.find((t) => t.typeId === WOOD_TRACK)?.baseRepeatCounter ?? 0;
    const factor = sim.content.jobExperience.find((t) => t.typeId === WOOD_TRACK)?.experienceFactor ?? 0;
    const tree = sim.world.create();
    sim.world.add(tree, Position, { x: fx.fromInt(1), y: fx.fromInt(1) });
    sim.world.add(tree, Resource, { goodType: WOOD, remaining: 4, harvestAtomic: 24 });
    stampResourceFootprintData(sim.world, tree, anchorOnlyFootprint());
    sim.world.add(tree, Felling, { chops: 0 });
    const swing = () => {
      addCurrentAtomic(sim.world, e, {
        atomicId: 24,
        duration: 1,
        effect: { kind: 'harvest', resource: tree, goodType: WOOD },
        targetEntity: null,
        targetTile: null,
      });
      atomicSystem(sim.world, nextTickCtxOf(sim));
      removeCurrentAtomic(sim.world, e); // each swing starts clean
    };
    for (let stroke = 1; stroke < strokes; stroke++) swing(); // nothing extracted yet
    expect(sim.world.get(e, SettlerProgress).experience.size).toBe(0);
    swing(); // the felling stroke - the whole 4-unit trunk drops
    expect(sim.world.has(tree, Resource)).toBe(false);
    expect(sim.world.get(e, SettlerProgress).experience.get(WOOD_TRACK)).toBe(factor); // one work
  });
});
