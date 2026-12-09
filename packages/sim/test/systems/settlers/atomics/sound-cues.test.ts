import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AtomicClock,
  addCurrentAtomic,
  atomicElapsed,
  CurrentAtomic,
  Felling,
  Position,
  Resource,
  setSettlerJob,
} from '../../../../src/components/index.js';
import type { AtomicEffect } from '../../../../src/core/atomic-effect.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { fx, Simulation } from '../../../../src/index.js';
import {
  anchorOnlyFootprint,
  atomicSystem,
  stampResourceFootprintData,
} from '../../../../src/systems/index.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../../fixtures/content.js';
import { fixtureTick, nextTickCtxOf } from '../../../fixtures/context.js';
import { settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap as grassMap } from '../../../fixtures/terrain.js';

/**
 * The AtomicSystem's authored sound cues: a settler's action sounds on its animation's
 * `event <at> 34 <id>` frames (`ATOMIC_ANIMATION_EVENT_TYPE_PLAY_SOUND_FX`), carrying the sound bank's
 * `logicSoundType` id. The engine picks no sound of its own, so a clip with no such row is silent.
 */

const PLAY_SOUND_FX = 34;
const VIKING = 1;
const CIVILIST_JOB = 6;
const COLLECTOR_JOB = 8;
/** `logicSoundType` ids the clips below name - the axe and the male chat voice. */
const AXE = 9;
const VOICE = 61;

const CHOP_ATOMIC = 24;
/** The shared fixture's woodcutter and its wood good - the trade that binds `viking_chop` to CHOP_ATOMIC. */
const WOODCUTTER_JOB = 1;
const WOOD = 1;
const SILENT_ATOMIC = 25;
const TWO_CUE_ATOMIC = 26;
const OVERRUN_ATOMIC = 27;
const CIVILIST_ONLY_ATOMIC = 28;
const EDGE_ATOMIC = 29;

const CHOP_LENGTH = 6;

/** Content whose clips differ only in their cue rows, so each case reads as one authored difference. */
function cueContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      // Nothing here harvests or builds; the swings run on their animation clocks alone. The two trades
      // exist only so the `setatomic` rows below resolve.
      goods: [],
      jobs: [
        { typeId: CIVILIST_JOB, id: 'civilian', allowedAtomics: [CIVILIST_ONLY_ATOMIC] },
        { typeId: COLLECTOR_JOB, id: 'collector', baseJob: CIVILIST_JOB },
      ],
      buildings: [],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          atomicBindings: [
            { jobType: COLLECTOR_JOB, atomicId: CHOP_ATOMIC, animation: 'chop' },
            { jobType: COLLECTOR_JOB, atomicId: SILENT_ATOMIC, animation: 'silent' },
            { jobType: COLLECTOR_JOB, atomicId: TWO_CUE_ATOMIC, animation: 'two_cue' },
            { jobType: COLLECTOR_JOB, atomicId: OVERRUN_ATOMIC, animation: 'overrun' },
            { jobType: COLLECTOR_JOB, atomicId: EDGE_ATOMIC, animation: 'edge' },
            // Bound on the civilian body only, the original's `baseatomics 6` inheritance.
            { jobType: CIVILIST_JOB, atomicId: CIVILIST_ONLY_ATOMIC, animation: 'inherited' },
          ],
        },
      ],
      atomicAnimations: [
        {
          id: 'chop',
          name: 'chop',
          length: CHOP_LENGTH,
          events: [{ at: 4, type: PLAY_SOUND_FX, value: AXE }],
        },
        { id: 'silent', name: 'silent', length: CHOP_LENGTH },
        {
          id: 'two_cue',
          name: 'two_cue',
          length: CHOP_LENGTH,
          events: [
            { at: 2, type: PLAY_SOUND_FX, value: AXE },
            { at: 5, type: PLAY_SOUND_FX, value: VOICE },
          ],
        },
        // A cue the data puts past the clip's own length.
        {
          id: 'overrun',
          name: 'overrun',
          length: CHOP_LENGTH,
          events: [{ at: 99, type: PLAY_SOUND_FX, value: AXE }],
        },
        // Cues on the clip's last frame and one past it.
        {
          id: 'edge',
          name: 'edge',
          length: CHOP_LENGTH,
          events: [
            { at: CHOP_LENGTH - 1, type: PLAY_SOUND_FX, value: AXE },
            { at: CHOP_LENGTH, type: PLAY_SOUND_FX, value: VOICE },
          ],
        },
        {
          id: 'inherited',
          name: 'inherited',
          length: CHOP_LENGTH,
          events: [{ at: 3, type: PLAY_SOUND_FX, value: VOICE }],
        },
      ],
    }),
  );
}

/** Run one `atomicId` swing to completion, returning `(tick, soundType)` for every cue it fired. */
function cuesOverSwing(
  jobType: number,
  atomicId: number,
  duration = CHOP_LENGTH,
  effect: AtomicEffect = { kind: 'idle' },
  clipTicks?: number,
): { tick: number; soundType: number; sip?: true }[] {
  const sim = new Simulation({ seed: 1, content: cueContent() });
  const e: Entity = settlerAt(sim, { jobType });
  addCurrentAtomic(sim.world, e, {
    atomicId,
    duration,
    ...(clipTicks === undefined ? {} : { clipTicks }),
    effect,
    targetEntity: null,
    targetTile: null,
  });
  const fired: { tick: number; soundType: number; sip?: true }[] = [];
  for (let tick = 1; tick <= Math.max(duration, CHOP_LENGTH); tick++) {
    sim.events.clear();
    atomicSystem(sim.world, nextTickCtxOf(sim));
    for (const ev of sim.events.current()) {
      if (ev.kind === 'atomicSound')
        fired.push({ tick, soundType: ev.soundType, ...(ev.sip ? { sip: ev.sip } : {}) });
    }
  }
  return fired;
}

describe('atomicSystem - authored sound cues', () => {
  it('fires the clip’s cue on the tick after its authored frame, with the id the data names', () => {
    expect(cuesOverSwing(COLLECTOR_JOB, CHOP_ATOMIC)).toEqual([{ tick: 5, soundType: AXE }]);
  });

  it('sounds the last frame on the completion tick and never a frame at the clip length', () => {
    expect(cuesOverSwing(COLLECTOR_JOB, EDGE_ATOMIC)).toEqual([{ tick: CHOP_LENGTH, soundType: AXE }]);
  });

  it('keeps a clip with no cue silent for the whole swing, completion included', () => {
    expect(cuesOverSwing(COLLECTOR_JOB, SILENT_ATOMIC)).toEqual([]);
  });

  it('fires every cue a clip authors, each on its own frame', () => {
    expect(cuesOverSwing(COLLECTOR_JOB, TWO_CUE_ATOMIC)).toEqual([
      { tick: 3, soundType: AXE },
      { tick: 6, soundType: VOICE },
    ]);
  });

  it('stays silent for a cue authored past the clip it belongs to', () => {
    // There is no frame to land on, and guessing one would put the sound somewhere the data never asked.
    expect(cuesOverSwing(COLLECTOR_JOB, OVERRUN_ATOMIC)).toEqual([]);
  });

  it('stays silent when the atomic runs shorter than the clip, so frames cannot be placed', () => {
    // The at-home sleeper's case: the drive starts a short `_home` twin under the bound clip's atomic id,
    // so the bound clip's frames belong to an animation this atomic is not playing.
    expect(cuesOverSwing(COLLECTOR_JOB, CHOP_ATOMIC, CHOP_LENGTH - 1)).toEqual([]);
    expect(cuesOverSwing(COLLECTOR_JOB, CHOP_ATOMIC)).toHaveLength(1); // same clip, its own clock
  });

  it('places the cues of a clip played faster or slower on the atomic tick its clip clock reaches them', () => {
    const idle: AtomicEffect = { kind: 'idle' };
    const half = CHOP_LENGTH / 2;
    const double = CHOP_LENGTH * 2;
    expect(cuesOverSwing(COLLECTOR_JOB, CHOP_ATOMIC, half, idle, CHOP_LENGTH)).toEqual([
      { tick: 3, soundType: AXE },
    ]);
    expect(cuesOverSwing(COLLECTOR_JOB, CHOP_ATOMIC, double, idle, CHOP_LENGTH)).toEqual([
      { tick: 10, soundType: AXE },
    ]);
    // Three times as fast, each cue still sounds once.
    expect(cuesOverSwing(COLLECTOR_JOB, TWO_CUE_ATOMIC, 2, idle, CHOP_LENGTH)).toEqual([
      { tick: 1, soundType: AXE },
      { tick: 2, soundType: VOICE },
    ]);
  });

  it('marks the cues of a draught drunk on a clip as a sip', () => {
    const drink: AtomicEffect = { kind: 'drink', slot: 0, goodType: 1 };
    expect(cuesOverSwing(COLLECTOR_JOB, CHOP_ATOMIC, CHOP_LENGTH, drink)).toEqual([
      { tick: 5, soundType: AXE, sip: true },
    ]);
  });

  it('sounds a clip a trade inherits from the civilian body', () => {
    expect(cuesOverSwing(COLLECTOR_JOB, CIVILIST_ONLY_ATOMIC)).toEqual([{ tick: 4, soundType: VOICE }]);
  });

  it('sounds the clip of a trade taken up while the atomic runs, from that tick on', () => {
    // The civilian binds no clip for this atomic, so only its end is ahead when the trade changes.
    const sim = new Simulation({ seed: 1, content: cueContent() });
    const e: Entity = settlerAt(sim, { jobType: CIVILIST_JOB });
    addCurrentAtomic(sim.world, e, {
      atomicId: TWO_CUE_ATOMIC,
      duration: CHOP_LENGTH,
      effect: { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });
    const fired: { tick: number; soundType: number }[] = [];
    for (let tick = 1; tick <= CHOP_LENGTH; tick++) {
      if (tick === 2) setSettlerJob(sim.world, e, COLLECTOR_JOB);
      sim.events.clear();
      atomicSystem(sim.world, nextTickCtxOf(sim));
      for (const ev of sim.events.current()) {
        if (ev.kind === 'atomicSound') fired.push({ tick, soundType: ev.soundType });
      }
    }
    expect(fired).toEqual([
      { tick: 3, soundType: AXE },
      { tick: 6, soundType: VOICE },
    ]);
  });

  it('sounds a counted stroke and its follow-through once each, the rest never', () => {
    // The fixture chop is 3 ticks with its cue at frame 2. A counted stroke that leaves the tree standing
    // re-arms the clip as its follow-through, so the cue fires for both clips; the rest clip that follows
    // carries no cue.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 1) });
    const cutter = settlerAt(sim, {
      jobType: WOODCUTTER_JOB,
      position: { x: fx.fromInt(0), y: fx.fromInt(0) },
    });
    const content = testContent();
    const yieldPerNode = content.goods.find((g) => g.id === 'wood')?.gathering?.yieldPerNode ?? 0;
    const tree = sim.world.create();
    sim.world.add(tree, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
    sim.world.add(tree, Resource, { goodType: WOOD, remaining: yieldPerNode, harvestAtomic: CHOP_ATOMIC });
    stampResourceFootprintData(sim.world, tree, anchorOnlyFootprint());
    sim.world.add(tree, Felling, { chops: 0 });
    addCurrentAtomic(sim.world, cutter, {
      atomicId: CHOP_ATOMIC,
      duration: 3,
      effect: { kind: 'harvest', resource: tree, goodType: WOOD },
      targetEntity: tree,
      targetTile: null,
    });

    let chopClips = 0;
    let cues = 0;
    for (let tick = 0; tick < 60; tick++) {
      if (!sim.world.has(cutter, CurrentAtomic)) break;
      const atomic = sim.world.get(cutter, CurrentAtomic);
      if (
        atomic.atomicId === CHOP_ATOMIC &&
        atomicElapsed(sim.world.get(cutter, AtomicClock), fixtureTick(sim)) === 0
      )
        chopClips += 1;
      sim.events.clear();
      atomicSystem(sim.world, nextTickCtxOf(sim));
      cues += sim.events.current().filter((ev) => ev.kind === 'atomicSound').length;
    }

    expect(chopClips).toBe(2); // the counted stroke and its follow-through
    expect(cues).toBe(chopClips);
    expect(sim.world.get(tree, Felling).chops).toBe(1); // the follow-through landed nothing
  });
});
