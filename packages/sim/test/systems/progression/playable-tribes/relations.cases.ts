import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { mayAttack, mayHunt } from '../../../../src/systems/index.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../../fixtures/content.js';
import { tribeContent } from './support.js';

/** `jobtypes.ini` 15 "hunter" - the trade the fixtures declare with the slug `mayHunt` classifies on. */
const HUNTER_JOB = 15;

describe('mayAttack (the combat hostility relation)', () => {
  it('is false within a tribe (friendly fire is off)', () => {
    const content = tribeContent();
    expect(mayAttack(content, 1, 1)).toBe(false); // viking vs viking
    expect(mayAttack(content, 8, 8)).toBe(false); // bear vs bear (same tribe)
  });

  it('is true between two different civilizations (player-vs-player)', () => {
    const content = tribeContent();
    expect(mayAttack(content, 1, 2)).toBe(true); // viking -> frank
    expect(mayAttack(content, 2, 1)).toBe(true); // frank -> viking
  });

  it('lets a civilization engage an AGGRESSIVE animal but leaves a PASSIVE animal alone', () => {
    const content = tribeContent();
    expect(mayAttack(content, 1, 8)).toBe(true); // viking -> aggressive bear
    expect(mayAttack(content, 1, 9)).toBe(false); // viking -> passive wolves - hunting is separate
  });

  it('treats a MONSTER tribe as a civilization on both sides, not as wildlife', () => {
    // The werewolf (6) has no animaltypes record, so it is not wildlife: the passive-animal exemption
    // must not cover it, in either direction.
    const content = tribeContent();
    expect(mayAttack(content, 1, 6)).toBe(true); // viking -> werewolf
    expect(mayAttack(content, 6, 1)).toBe(true); // werewolf -> viking
  });

  it('puts a MONSTER tribe and wildlife on opposite sides, the way a civilization stands to them', () => {
    // The pair the reclassification actually changes on the maps: a monster is always a seat's unit and
    // wild game is never owned, so the owner short-circuit in targeting cannot decide it and this relation
    // does. Reading the tech graph instead would have made both sides animals and left them inert.
    const content = tribeContent();
    expect(mayAttack(content, 6, 8)).toBe(true); // werewolf -> aggressive bear
    expect(mayAttack(content, 8, 6)).toBe(true); // aggressive bear -> werewolf
    expect(mayAttack(content, 6, 9)).toBe(false); // werewolf -> passive wolf: hunting is the separate path
    expect(mayAttack(content, 9, 6)).toBe(false); // a passive animal still attacks nothing
  });

  it('exempts a cannotBeAttacked animal from a civilization, while it can still attack', () => {
    const content = parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        goods: [{ typeId: 0, id: 'none' }],
        jobs: [{ typeId: 0, id: 'idle' }],
        buildings: [{ typeId: 1, id: 'headquarters', kind: 'storage' }],
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: 0, kind: 'good', targetId: 0 }],
          },
          {
            typeId: 5,
            id: 'bees',
            kind: 'animal',
            atomicBindings: [{ jobType: 0, atomicId: 1, animation: 'b' }],
          },
        ],
        animals: [{ id: 'bee', tribeType: 5, aggressive: true, cannotBeAttacked: true, hitpointsAdult: 200 }],
      }),
    );
    expect(mayAttack(content, 1, 5)).toBe(false); // viking cannot attack the bee (decorative-fauna exempt)
    expect(mayAttack(content, 5, 1)).toBe(true); // but the aggressive bee can attack the viking
  });
});

describe('mayHunt (the hunter predation relation)', () => {
  it('lets a HUNTER strike a warrantable animal, but a non-hunter / non-prey target does not', () => {
    const content = tribeContent();
    expect(mayHunt(content, HUNTER_JOB, 10)).toBe(true); // hunter -> the warrantable cow
    expect(mayHunt(content, 1, 10)).toBe(false); // a non-hunter trade does not hunt
    expect(mayHunt(content, null, 10)).toBe(false); // a jobless settler does not hunt
    expect(mayHunt(content, HUNTER_JOB, 8)).toBe(false); // hunter -> aggressive bear (not warrantable)
    expect(mayHunt(content, HUNTER_JOB, 9)).toBe(false); // hunter -> wild wolf (not warrantable)
    expect(mayHunt(content, HUNTER_JOB, 1)).toBe(false); // a civilization is not huntable prey
  });
});
