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

  it('treats an UNKNOWN target tribe (no record) as a civilization, a valid enemy', () => {
    // The three-truth-states rule: a no-record different tribe is not an animal, so it stays a PvP enemy.
    expect(mayAttack(tribeContent(), 1, 99)).toBe(true);
  });

  it('lets a civilization engage an AGGRESSIVE animal but leaves a PASSIVE animal alone', () => {
    const content = tribeContent();
    expect(mayAttack(content, 1, 8)).toBe(true); // viking -> aggressive bear
    expect(mayAttack(content, 1, 9)).toBe(false); // viking -> passive wolves - hunting is separate
  });

  it('lets an aggressive animal attack a civilization (the unprovoked drive)', () => {
    expect(mayAttack(tribeContent(), 8, 1)).toBe(true); // bear -> viking
  });

  it('is false between two animals (no inter-species wildlife aggression)', () => {
    expect(mayAttack(tribeContent(), 8, 9)).toBe(false); // bear -> wolves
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

  it('a PASSIVE animal (a record that sets no aggression) attacks NOTHING (the gate is self-contained)', () => {
    const content = tribeContent();
    // wolves (tribe 9) carry an animaltypes record with every behaviour flag at its default.
    expect(mayAttack(content, 9, 1)).toBe(false); // passive wolf -> viking: no fight
    expect(mayAttack(content, 9, 2)).toBe(false); // passive wolf -> frank: no fight
    expect(mayAttack(content, 9, 8)).toBe(false); // passive wolf -> bear: animals don't fight anyway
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

  it('still exempts a cannotBeAttacked animal even when warrantable', () => {
    const content = parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: 21, id: 'meat', atomics: { harvest: 33 } },
        ],
        jobs: [
          { typeId: 0, id: 'idle' },
          { typeId: HUNTER_JOB, id: 'hunter' },
        ],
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
            id: 'tame_bees',
            kind: 'animal',
            atomicBindings: [{ jobType: 0, atomicId: 1, animation: 'b' }],
          },
        ],
        animals: [
          { id: 'tame_bee', tribeType: 5, cannotBeAttacked: true, warrantable: true, hitpointsAdult: 200 },
        ],
      }),
    );
    // The cannotBeAttacked exemption holds for hunting too - a hunter can no more strike it than a soldier.
    expect(mayHunt(content, HUNTER_JOB, 5)).toBe(false);
  });
});
