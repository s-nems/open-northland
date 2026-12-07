import { type ContentSet, parseContentSet } from '@open-northland/data';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../../fixtures/content.js';

/**
 * The playable-tribes read view - `playableTribes`/`isPlayableTribe` distinguish the controllable
 * civilizations from the monster and animal tribes *by the data alone* (a non-empty `jobEnables` tech
 * graph), never by a hardcoded name or count. These tests pin that data-defined split: a civilization
 * (carries `jobEnables`) is playable, a record-less monster tribe and an animal are not, the list is sorted by
 * `typeId` regardless of declaration order, and the membership predicate matches the list (incl. the
 * unknown-tribe boundary). A pure read over content - no world, no mechanic added.
 */

// Two civilizations and two animal tribes, deliberately declared OUT of typeId order so the sort is
// exercised. A civilization is signed by a `jobEnables` edge; wildlife by an `animaltypes` record.
export function tribeContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: 3, id: 'coin' }, // the good a frank's tech edge unlocks
        { typeId: 21, id: 'meat', atomics: { harvest: 33 } },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: 5, id: 'civilian' }, // the enabling job both tech edges hang off
        { typeId: 15, id: 'hunter' }, // the predation trade `mayHunt` gates on
      ],
      buildings: [
        { typeId: 1, id: 'headquarters', kind: 'storage' },
        { typeId: 4, id: 'home', kind: 'home' }, // the building a viking's tech edge unlocks
      ],
      tribes: [
        // frank (typeId 2) declared first - a civilization (has a tech-graph edge).
        {
          typeId: 2,
          id: 'frank',
          kind: 'civilization',
          jobEnables: [{ jobType: 5, kind: 'good', targetId: 3 }],
        },
        // wolves (typeId 9) - an animal: it carries the passive `animaltypes` record below.
        {
          typeId: 9,
          id: 'wolves',
          kind: 'animal',
          atomicBindings: [{ jobType: 0, atomicId: 1, animation: 'wolf_walk' }],
        },
        // viking (typeId 1) declared after frank - proves the sort, not declaration order.
        {
          typeId: 1,
          id: 'viking',
          kind: 'civilization',
          jobEnables: [{ jobType: 5, kind: 'house', targetId: 4 }],
        },
        // bears (typeId 8) - another animal, recorded below as the aggressive one.
        {
          typeId: 8,
          id: 'bears',
          kind: 'animal',
          atomicBindings: [{ jobType: 0, atomicId: 1, animation: 'bear_walk' }],
        },
        // cows (typeId 10) - a huntable prey animal (the `mayHunt` fixture).
        {
          typeId: 10,
          id: 'cows',
          kind: 'animal',
          atomicBindings: [{ jobType: 0, atomicId: 1, animation: 'cow_walk' }],
        },
        // werewolf (typeId 6) - a MONSTER tribe: no tech graph AND no `animaltypes` record, the shape
        // `logicdefines.inc` gives TRIBE_TYPE_HUMAN_WERESNAKE/WEREWOLF. Neither playable nor wildlife.
        {
          typeId: 6,
          id: 'werewolf',
          kind: 'monster',
          monster: { forms: [{ jobType: 0, species: 'werewolf' }] },
          atomicBindings: [{ jobType: 0, atomicId: 1, animation: 'ww_walk' }],
        },
      ],
      // The werewolf tribe's one form.
      species: [{ typeId: 1, id: 'werewolf', tribe: 6, playedJob: 0, fights: false }],
      // animaltypes records (keyed on tribeType) - carrying one is what makes a tribe wildlife. The
      // bears (8) are aggressive with a HP pool; the wolves (9) are the all-defaults PASSIVE animal. A
      // cannotBeAttacked entry for tribe 8 is NOT added so the bear stays attackable; a separate
      // exemption case is exercised in the mayAttack block with an inline content set.
      animals: [
        {
          id: 'bear',
          tribeType: 8,
          aggressive: true,
          getAngry: true,
          hitpointsAdult: 15000,
          // hitpoints_baby - the juvenile pool animalBabyHitpoints surfaces; deliberately < adult and
          // not derivable from it, proving it is a distinct extracted field, not adult-with-a-discount.
          hitpointsBaby: 8000,
          // herd/spawn params the herdParams read view surfaces
          maximumGroupSize: 4,
          searchForLeader: true,
          maximumLeaderDistance: 5,
          maximumDistanceToBirthPoint: 12,
          maximumDistanceToStayPoint: 7,
          // locomotion params the locomotionOf read view surfaces
          moveSpeed: 8,
          runSpeed: 5,
          // ignorehouses - a bear barges through buildings (ignoresHousesAnimal); NOT warrantable (not game).
          ignoreHouses: true,
        },
        // The cow (tribe 10) is CATCHABLE livestock: passive (not aggressive/getAngry), and WARRANTABLE
        // (game - isHuntablePrey); it does NOT ignore houses (paths around them like any settler).
        { id: 'cow', tribeType: 10, catchable: true, warrantable: true, hitpointsAdult: 1000 },
        // The wolf (tribe 9) is a PASSIVE wild animal: a record with every behaviour flag left at its
        // default - not aggressive, not getAngry, not catchable, not warrantable.
        { id: 'wolf', tribeType: 9, hitpointsAdult: 500 },
      ],
    }),
  );
}
