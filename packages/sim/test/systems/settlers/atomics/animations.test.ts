import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { isStrokeCountedAtomic } from '../../../../src/systems/index.js';
import {
  ATOMIC_EVENT_TYPE_PICKUP,
  ATOMIC_EVENT_TYPE_SPLIT_UP,
  ATOMIC_EVENT_TYPE_TRANSFORM,
  atomicDuration,
} from '../../../../src/systems/readviews/animations.js';
import { playedIdentity } from '../../../../src/systems/readviews/index.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../../fixtures/content.js';

describe('atomicDuration', () => {
  const VIKING = 1;
  const CIVILIST = 6;
  const CARRIER = 24;
  const PICKUP = 22;
  function boundContent(): ContentSet {
    return parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        goods: [{ typeId: 0, id: 'none' }],
        jobs: [
          { typeId: CIVILIST, id: 'civilian', allowedAtomics: [PICKUP] },
          { typeId: CARRIER, id: 'carrier', baseJob: CIVILIST },
        ],
        buildings: [{ typeId: 1, id: 'headquarters', kind: 'storage' }],
        tribes: [
          {
            typeId: VIKING,
            id: 'viking',
            kind: 'civilization',
            atomicBindings: [{ jobType: CIVILIST, atomicId: PICKUP, animation: 'viking_civilist_pickup' }],
          },
        ],
        atomicAnimations: [{ id: 'viking_civilist_pickup', name: 'viking_civilist_pickup', length: 20 }],
      }),
    );
  }

  it('plays the civilian clip length for a trade that binds none itself', () => {
    const content = boundContent();
    expect(atomicDuration(content, playedIdentity(VIKING, CIVILIST), PICKUP)).toBe(20);
    expect(atomicDuration(content, playedIdentity(VIKING, CARRIER), PICKUP)).toBe(20);
  });
});

describe('isStrokeCountedAtomic', () => {
  const VIKING = 1;
  const COLLECTOR = 8;
  const FELL = 24;
  const MINE = 25;
  const PICK = 30;
  const BARE = 31;
  const UNBOUND = 99;
  const collector = playedIdentity(VIKING, COLLECTOR);
  const clipWith = (name: string, type?: number) => ({
    id: name,
    name,
    length: 30,
    events: type === undefined ? [] : [{ at: 20, type }],
  });
  function gatherContent(): ContentSet {
    return parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        goods: [{ typeId: 0, id: 'none' }],
        jobs: [{ typeId: COLLECTOR, id: 'collector' }],
        buildings: [{ typeId: 1, id: 'headquarters', kind: 'storage' }],
        tribes: [
          {
            typeId: VIKING,
            id: 'viking',
            kind: 'civilization',
            atomicBindings: [
              { jobType: COLLECTOR, atomicId: FELL, animation: 'harvest_tree' },
              { jobType: COLLECTOR, atomicId: MINE, animation: 'harvest_stone' },
              { jobType: COLLECTOR, atomicId: PICK, animation: 'harvest_mushroom' },
              { jobType: COLLECTOR, atomicId: BARE, animation: 'harvest_bare' },
            ],
          },
        ],
        atomicAnimations: [
          clipWith('harvest_tree', ATOMIC_EVENT_TYPE_TRANSFORM),
          clipWith('harvest_stone', ATOMIC_EVENT_TYPE_SPLIT_UP),
          clipWith('harvest_mushroom', ATOMIC_EVENT_TYPE_PICKUP),
          clipWith('harvest_bare'),
        ],
      }),
    );
  }

  it('counts strokes on a transform or split-up clip', () => {
    const content = gatherContent();
    expect(isStrokeCountedAtomic(content, collector, FELL)).toBe(true);
    expect(isStrokeCountedAtomic(content, collector, MINE)).toBe(true);
  });

  it('takes a unit per clip on a pickup clip, one with no work event, or an unbound atomic', () => {
    const content = gatherContent();
    expect(isStrokeCountedAtomic(content, collector, PICK)).toBe(false);
    expect(isStrokeCountedAtomic(content, collector, BARE)).toBe(false);
    expect(isStrokeCountedAtomic(content, collector, UNBOUND)).toBe(false);
  });
});
