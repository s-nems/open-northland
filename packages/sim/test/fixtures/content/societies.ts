import { CIVILIAN_FOLD_JOBS } from './economy.js';

/**
 * The `event <at> 1 -100` / `<at> 2 -100` pair every work clip carries, scaled to this fixture's
 * three-tick swings: the real clips spend 100 reserve units over roughly thirty ticks, so a swing a tenth
 * as long costs a tenth as much and the per-tick work drain stays faithful.
 */
function workDrain(): { at: number; type: number; value: number }[] {
  return [
    { at: 1, type: 1, value: -10 },
    { at: 1, type: 2, value: -10 },
  ];
}

export const societyContent = {
  tribes: [
    {
      typeId: 1,
      id: 'viking',
      kind: 'civilization',
      // The woodcutter (job 1) plays "viking_chop" for the harvest atomic (24); the planner
      // resolves its duration through this binding -> atomicAnimations length below. The eat atomic
      // (10, the original's eat-slot id) binds to "viking_eat" for every job (the woodcutter's row
      // is enough for the slice - a settler eats with the eat atomic regardless of trade). The
      // sleep atomic (8, the original's sleep-slot id) binds to "viking_sleep" the same way.
      atomicBindings: [
        { jobType: 1, atomicId: 24, animation: 'viking_chop' },
        // The MINER (job 5) plays "viking_mine" for the stone harvest atomic (25) - the planner
        // resolves the chip duration through this binding -> atomicAnimations length below.
        { jobType: 5, atomicId: 25, animation: 'viking_mine' },
        { jobType: 1, atomicId: 10, animation: 'viking_eat' },
        { jobType: 1, atomicId: 8, animation: 'viking_sleep' },
        // The civilian rows the original authors (`setatomic 6 8/10/12`); every trade with no row of
        // its own resolves its meal, its rest and its prayer through them.
        { jobType: 6, atomicId: 10, animation: 'viking_eat' },
        { jobType: 6, atomicId: 8, animation: 'viking_sleep' },
        { jobType: 6, atomicId: 12, animation: 'viking_pray' },
        // The staged civilians have no base job, as the real woman and children; they play the civilian's
        // clips under rows of their own, as the real ones bind theirs.
        ...CIVILIAN_FOLD_JOBS.flatMap((jobType) => [
          { jobType, atomicId: 10, animation: 'viking_eat' },
          { jobType, atomicId: 8, animation: 'viking_sleep' },
          { jobType, atomicId: 12, animation: 'viking_pray' },
        ]),
        // The soldier swings the same work clip as the woodcutter, so the rule that a trade which never
        // goes home spends its rest whole out in the field is observable on one clip.
        { jobType: 31, atomicId: 24, animation: 'viking_chop' },
        // The pray atomic (12, the original's pray-slot id) binds to "viking_pray" - the planner
        // resolves its duration through this binding -> atomicAnimations length below.
        { jobType: 1, atomicId: 12, animation: 'viking_pray' },
        // The attack atomic (81, the original's `setatomic <job> 81 "..._attack"` slot) binds to
        // "viking_attack" - the CombatSystem resolves the swing's duration through this binding.
        { jobType: 1, atomicId: 81, animation: 'viking_attack' },
        // The HUNTER (job 15) binds the SAME attack atomic (81) to "viking_hunter_attack" - the
        // original's `setatomic 15 81 "viking_hunter_attack"`. A hunter's strike on prey reuses the
        // combat attack path; the CombatSystem resolves its swing duration through this binding.
        { jobType: 15, atomicId: 81, animation: 'viking_hunter_attack' },
        // The FARMER (job 18) binds its three field atomics (the original's `setatomic 18 29/34/35`)
        // so the sow/water/reap durations resolve through the animation lengths below.
        { jobType: 18, atomicId: 29, animation: 'viking_reap' },
        { jobType: 18, atomicId: 34, animation: 'viking_sow' },
        { jobType: 18, atomicId: 35, animation: 'viking_water' },
        // The gossip pair: talk (14) / listen (15), the original's `setatomic 5/6 14/15` slots - the
        // GossipSystem resolves the round duration and the channel-3 refill pulses through these.
        { jobType: 1, atomicId: 14, animation: 'viking_talk' },
        { jobType: 1, atomicId: 15, animation: 'viking_listen' },
      ],
      // Tech-graph edges. (1) the carpenter (job 2) unlocks the smithy (house 4): the placement gate
      // (buildingEnabled) reads this - the smithy can only be placed once a carpenter settler exists.
      // (2) the WOODCUTTER (job 1) unlocks producing PLANK (good 2): the production gate (goodEnabled)
      // reads this - a sawmill can't make planks until a woodcutter is alive in the tribe, even when
      // its own carpenter operator is present. The HQ/sawmill (houses 1/2) carry no house edge so
      // they stay ungated for placement; the slice always has a woodcutter so the golden is unaffected.
      jobEnables: [
        { jobType: 2, kind: 'house', targetId: 4 },
        { jobType: 1, kind: 'good', targetId: 2 },
      ],
      // The XP threshold (the `needfor*` half): a `needforgood` on PLANK (good 2, 30 repeats of the
      // woodcutter-wood track typeId 1) - the accrued-XP gate on top of the `jobEnables` who-unlocks-it
      // gate, exercised by `settlerMeetsNeed`/`experienceRequirementMet` (progression/system.test.ts).
      // It also arms the per-operator PRODUCTION gate (`craftablePool`): a carpenter may not craft
      // planks until it earned those repeats, so production fixtures spawn their operators pre-seeded
      // (`PLANK_GATE_EARNED`) and the golden slice's carpenter spawns with the XP earned. PLANK is
      // never *harvested*, so the AI harvest-side gate (nearestHarvestableFor) stays inert here;
      // harvest-need-gate.test.ts injects a thresholded HARVESTABLE good for that path. A `train`
      // requirement (a schooling cost, not an accrued-XP threshold) confirms the reader skips it.
      jobRequirements: [
        { requirement: 'need', target: 'good', targetId: 2, amount: 30, experienceTypes: [1] },
        { requirement: 'train', target: 'good', targetId: 2, amount: 999, experienceTypes: [77] },
      ],
    },
    // A second nation with no rules of its own, whose building set gives a test another nation's houses.
    { typeId: 2, id: 'frank', kind: 'civilization' },
    {
      // A PASSIVE animal tribe (typeId 9): its `animaltypes` record below leaves every behaviour flag
      // at its default, which is what makes it wildlife (`isAnimalTribe`) without making it hostile.
      // It binds the attack atomic (81) so an animal *could* swing, which lets the combat test prove
      // the animal is left out of the **player-vs-player** drive by its tribe class, not by being
      // unarmed. Declared AFTER the viking so `tribes[0]` stays the viking (other fixtures index it).
      typeId: 9,
      id: 'test_wolves',
      kind: 'animal',
      atomicBindings: [{ jobType: 1, atomicId: 81, animation: 'wolf_attack' }],
    },
    {
      // An AGGRESSIVE animal tribe (bear, typeId 10): like the wolves it carries an `animaltypes`
      // record (so `isAnimalTribe` is true), and that record sets `aggressive`, so it
      // DOES run the civ-vs-animal attack drive - a bear charges a nearby settler, and the settler
      // fights back (the mutual `mayAttack` relation). Binds the attack atomic (81) so it can swing.
      typeId: 10,
      id: 'test_bear',
      kind: 'animal',
      atomicBindings: [
        { jobType: 1, atomicId: 81, animation: 'bear_attack' },
        // A civilian row on an animal tribe, as the real `bears` tribe carries 26 of them pointing at
        // `byzantine_civilist_*`: a beast must not inherit it, since it is the human bodies' fallback.
        { jobType: 6, atomicId: 81, animation: 'viking_attack' },
      ],
    },
    {
      // A decorative-fauna animal tribe (bee, typeId 11): a known animal tribe whose
      // `animaltypes` record sets `cannotBeAttacked`, so a civilization is EXEMPT from attacking it
      // (the bee is never a valid target) - even though the record also flags it aggressive.
      typeId: 11,
      id: 'test_bees',
      kind: 'animal',
    },
    {
      // A PASSIVE-but-PROVOKABLE animal tribe (boar, typeId 12): a known animal tribe whose
      // `animaltypes` record sets `getAngry` (and NOT `aggressive`) - it picks no fight on its
      // own, but if STRUCK it turns hostile for `angryGameTime` ticks (the provoked-anger half). Binds
      // the attack atomic (81) so a provoked boar can swing back.
      typeId: 12,
      id: 'test_boar',
      kind: 'animal',
      atomicBindings: [{ jobType: 1, atomicId: 81, animation: 'boar_attack' }],
    },
    {
      // A CATCHABLE prey animal tribe (cow, typeId 13): a known animal tribe whose
      // `animaltypes` record sets `catchable` (and is passive - not aggressive, not getAngry). An
      // ordinary civilization leaves it alone, but a HUNTER (job 15) may strike it (the hunter-strike
      // mechanic). It binds no attack atomic - prey doesn't fight back unless provoked, and a plain cow
      // isn't even `getAngry`.
      typeId: 13,
      id: 'test_cow',
      kind: 'animal',
    },
    {
      // A CATCHABLE-and-PROVOKABLE prey animal tribe (deer, typeId 14): `catchable` AND `getAngry` (NOT
      // aggressive). A hunter's strike on it is the PROVOCATION SOURCE - the hit stamps an `Anger` timer
      // so the deer fights back, exactly the source the anger timer waits on. Binds the attack atomic so
      // a provoked deer can swing back.
      typeId: 14,
      id: 'test_deer',
      kind: 'animal',
      atomicBindings: [{ jobType: 1, atomicId: 81, animation: 'deer_attack' }],
    },
    {
      // The DECORATIVE swarm tribe (typeId 15): carries the `hitpoints 0` butterfly record below.
      typeId: 15,
      id: 'test_butterfly',
      kind: 'animal',
    },
    {
      // The MONSTER tribe (typeId 16), the weresnake/werewolf shape: no `animaltypes` record, so it is
      // not wildlife, and of no trade and no economy; its people are monsters of its species below.
      typeId: 16,
      id: 'test_monster',
      kind: 'monster',
      monster: { forms: [{ jobType: 31, species: 'test_monster' }] },
      atomicBindings: [{ jobType: 31, atomicId: 81, animation: 'monster_attack' }],
    },
  ],
  // The monster tribe's one species, played as the unarmed soldier, which fights; no rules of its own,
  // so it keeps the common person's hitpoints, DEFEND start and bare hide.
  species: [{ typeId: 1, id: 'test_monster', tribe: 16, playedJob: 31, fights: true }],
  // animaltypes.ini records, keyed on `tribeType` (an animal's identity IS its tribe) - carrying one
  // is what makes a tribe wildlife. The bear (tribe 10) is `aggressive` (attacks civilizations
  // unprovoked) with an adult HP pool the `Health`-stamp reads; the wolves (tribe 9) are the
  // all-defaults PASSIVE animal - not aggressive, never targeted. A `cannotBeAttacked` bee (tribe 11)
  // is recorded to exercise the decorative-fauna target exemption.
  animals: [
    // The bear also carries herd params so the spawnAnimalHerd command has a real group to place: a
    // pack of 3 that follows a leader (searchForLeader). All three distances are half-cell nodes: 2 from
    // its birth point, 3 from its leader (maximumLeaderDistance, the herdingSystem cohesion radius), and
    // 6 from its own stay point (maximumDistanceToStayPoint, the animalWanderSystem territory leash).
    // `moveSpeed 8` and `runSpeed 4` exercise the walk and fast gaits through
    // MoveStepPeriod. Gait changes at waypoint boundaries in this simulation.
    {
      id: 'bear',
      tribeType: 10,
      aggressive: true,
      getAngry: true,
      hitpointsAdult: 15000,
      maximumGroupSize: 3,
      searchForLeader: true,
      maximumLeaderDistance: 3,
      maximumDistanceToBirthPoint: 2,
      maximumDistanceToStayPoint: 6,
      moveSpeed: 8,
      runSpeed: 4,
    },
    // The bee is a SOLITARY animal (no maximumGroupSize, searchForLeader false) - the spawn places
    // exactly one and adds no HerdMember.
    { id: 'bee', tribeType: 11, aggressive: true, cannotBeAttacked: true, hitpointsAdult: 200 },
    // The butterfly is a DECORATIVE `hitpoints 0` record (the real butterflies/bees/mosquitos shape):
    // a swarm effect, not a creature - spawnAnimalHerd spawns nothing for it.
    { id: 'butterfly', tribeType: 15, hitpointsAdult: 0, maximumGroupSize: 2 },
    // The boar is PASSIVE but PROVOKABLE: `getAngry` (NOT `aggressive`) with an `angryGameTime` of 10
    // - struck once, it stays hostile for 10 ticks then reverts. The provoked-anger fixture.
    {
      id: 'boar',
      tribeType: 12,
      getAngry: true,
      angryGameTime: 10,
      hitpointsAdult: 1000,
      moveSpeed: 8,
    },
    // The cow is passive livestock (`catchable`, NOT aggressive, NOT getAngry): an ordinary
    // civilization leaves it alone and it never fights back. `warrantable` makes a wild one game.
    {
      id: 'cow',
      tribeType: 13,
      catchable: true,
      warrantable: true,
      hitpointsAdult: 1000,
      maximumCadaverSize: 4,
    },
    // The deer is CATCHABLE AND PROVOKABLE: `catchable` + `getAngry` (NOT aggressive), `angryGameTime`
    // 10 - a hunter's strike provokes it (the provocation SOURCE), then it fights back for 10 ticks.
    {
      id: 'deer',
      tribeType: 14,
      catchable: true,
      warrantable: true,
      getAngry: true,
      angryGameTime: 10,
      hitpointsAdult: 1000,
      maximumCadaverSize: 3,
    },
    // The wolf is the PASSIVE wild animal: every behaviour flag left at its default - not aggressive,
    // not getAngry, not catchable, not warrantable. It is wildlife purely by having a record.
    { id: 'wolf', tribeType: 9, hitpointsAdult: 500 },
  ],
  atomicAnimations: [
    // The chop carries the original's mid-swing sound cue (`event <at> 34 9` - PLAY_SOUND_FX naming
    // the Woodcutter Axe `logicSoundType`) and its transform work event (`event <at> 18`), two thirds in
    // like `viking_collector_harvest_tree`. The mine and reap swings carry their split-up (13) and
    // transform (18) work events the same way, so all three count strokes.
    {
      id: 'viking_chop',
      name: 'viking_chop',
      length: 3,
      events: [{ at: 2, type: 34, value: 9 }, { at: 2, type: 18 }, ...workDrain()],
    },
    { id: 'viking_mine', name: 'viking_mine', length: 3, events: [{ at: 2, type: 13 }, ...workDrain()] },
    { id: 'viking_reap', name: 'viking_reap', length: 3, events: [{ at: 2, type: 18 }, ...workDrain()] },
    { id: 'viking_sow', name: 'viking_sow', length: 3, events: workDrain() },
    { id: 'viking_water', name: 'viking_water', length: 3, events: workDrain() },
    // One meal, the original's single `event 30 2 +4000` on the eat clip.
    { id: 'viking_eat', name: 'viking_eat', length: 5, events: [{ at: 3, type: 2, value: 4000 }] },
    // Interruptible like the original's outdoor sleep (`interruptable 1`) - a sleeper obeys an order at
    // once, while an unmarked clip (eat, the swings) defaults non-interruptible and parks orders.
    // Carries the outdoor clip's authored sound cue (`event <at> 34 35` - PLAY_SOUND_FX naming the Yawn
    // Man `logicSoundType`).
    {
      id: 'viking_sleep',
      name: 'viking_sleep',
      length: 6,
      interruptible: true,
      events: [
        { at: 1, type: 34, value: 35 },
        // The outdoor civilian clip's two `event <at> 1 +4000` rest pulses, at this clip's own pace.
        { at: 2, type: 1, value: 4000 },
        { at: 5, type: 1, value: 4000 },
      ],
    },
    // The pray clip's five `event <at> 4 +800` pulses, at this clip's own pace.
    {
      id: 'viking_pray',
      name: 'viking_pray',
      length: 7,
      events: [1, 2, 3, 4, 5].map((at) => ({ at, type: 4, value: 800 })),
    },
    // The talk/listen clips carry the original's channel-3 refill shape (five `event <at> 3 +800`
    // pulses totalling the 4000-unit full bar - `viking_civilist_talk`), compressed to a short
    // fixture length so gossip tests run in a handful of ticks. They also carry the original's voice
    // cues (`event <at> 34 61` - PLAY_SOUND_FX naming the SocialTalk `logicSoundType`): the talker's
    // opening line at frame 0, the listener's response mid-clip.
    {
      id: 'viking_talk',
      name: 'viking_talk',
      length: 20,
      interruptible: true,
      events: [
        { at: 0, type: 34, value: 61 },
        ...[4, 8, 12, 16, 19].map((at) => ({ at, type: 3, value: 800 })),
      ],
    },
    {
      id: 'viking_listen',
      name: 'viking_listen',
      length: 20,
      interruptible: true,
      events: [
        { at: 10, type: 34, value: 61 },
        ...[4, 8, 12, 16, 19].map((at) => ({ at, type: 3, value: 800 })),
      ],
    },
    // The swing carries the original's per-weapon sound cue (`event <at> 34 81` - PLAY_SOUND_FX naming
    // the Weapon Sword Short `logicSoundType`), as every `viking_soldier_attack_*` row does.
    {
      id: 'viking_attack',
      name: 'viking_attack',
      length: 4,
      events: [
        { at: 2, type: 34, value: 81 },
        { at: 4, type: 25 },
      ],
    },
    { id: 'viking_hunter_attack', name: 'viking_hunter_attack', length: 4, events: [{ at: 4, type: 25 }] },
    { id: 'wolf_attack', name: 'wolf_attack', length: 4, events: [{ at: 4, type: 25 }] },
    { id: 'bear_attack', name: 'bear_attack', length: 4, events: [{ at: 4, type: 25 }] },
    { id: 'boar_attack', name: 'boar_attack', length: 4, events: [{ at: 4, type: 25 }] },
    { id: 'deer_attack', name: 'deer_attack', length: 4, events: [{ at: 4, type: 25 }] },
  ],
  // Experience tracks (humanjobexperiencetypes): the woodcutter (job 1) has a wood-specific track
  // (good 1, the narrow `(job, good)` specialization) and a general track (no good) - so the
  // ProgressionSystem prefers the wood track when chopping wood and the general one otherwise. The
  // carpenter (job 2) has both shapes too so the production grant can prove it bypasses the
  // good-specific track; the carriers (jobs 36 and 24) carry the transport-trade general track.
  jobExperience: [
    {
      typeId: 1,
      id: 'woodcutter_wood',
      name: 'woodcutter wood',
      jobType: 1,
      goodTypes: [1],
      experienceFactor: 10,
    },
    { typeId: 2, id: 'woodcutter_general', name: 'woodcutter general', jobType: 1, experienceFactor: 1 },
    // The hunter's general track at its real row values (`humanjobexperiencetypes.ini` type 37): a
    // carcass harvest accrues it through the ordinary work-XP seam (no good-specific hunter track).
    { typeId: 37, id: 'hunter_general', name: 'hunter general', jobType: 15, experienceFactor: 200 },
    { typeId: 3, id: 'carpenter_general', name: 'carpenter general', jobType: 2, experienceFactor: 100 },
    {
      typeId: 4,
      id: 'carpenter_plank',
      name: 'carpenter plank',
      jobType: 2,
      goodTypes: [2],
      experienceFactor: 7,
    },
    { typeId: 5, id: 'carrier_general', name: 'carrier general', jobType: 36, experienceFactor: 50 },
    { typeId: 6, id: 'carrier_24_general', name: 'carrier general', jobType: 24, experienceFactor: 50 },
    { typeId: 63, id: 'trader_general', name: 'trader general', jobType: 25, experienceFactor: 100 },
  ],
};
