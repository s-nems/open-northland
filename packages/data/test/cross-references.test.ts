import { describe, expect, it } from 'vitest';
import { IR_VERSION, parseContentSet } from '../src/index.js';

/**
 * These lock the failure surface of `validateCrossReferences` (run inside `parseContentSet`): every
 * dangling-reference branch throws, and the deliberate carve-outs (the `vehicle` jobEnables kind, the
 * unchecked `experienceTypes`) do NOT. They are the safety net the decomposed validator must keep
 * green - a refactor that drops or inverts a check surfaces here, not silently in generated content.
 *
 * The set is hand-authored synthetic data (no game bytes): a minimal valid base plus one bad
 * reference per case. Everything not named defaults to an empty table, so each case exercises exactly
 * one rule.
 */
function base(): Record<string, unknown> {
  return {
    manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic-test-fixture' }, locale: 'eng' },
    goods: [
      { typeId: 0, id: 'none' },
      { typeId: 1, id: 'wood' },
    ],
    jobs: [
      { typeId: 0, id: 'idle' },
      { typeId: 1, id: 'chopper' },
    ],
    buildings: [],
  };
}

const UNKNOWN = 99;
/** A two-stage cadaver: each `transition` tuple is a pluck (event 3) into the other stage, yielding good
 *  1 then good 2. */
const CADAVER_STAGES = [
  { typeId: 79, id: 'cadaver_leather', transitions: [[3, 80, 2, -1, 1]] },
  { typeId: 80, id: 'cadaver_meat', transitions: [[3, 79, 2, -1, 2]] },
];

/** A one-level house of tribe 1 drawing building 1, its set, and a look of it a case breaks. */
const BUILDING_LOOK_ROWS = {
  buildings: [{ typeId: 1, id: 'hut', kind: 'home' }],
  tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
  buildingBobs: [
    {
      tribeId: 1,
      typeId: 1,
      level: 0,
      bmd: 'hut.bmd',
      paletteName: 'house01',
      editName: 'viking hut',
      bobId: 0,
    },
  ],
  buildingSets: [{ id: 'viking', nation: 1 }],
};
const BUILDING_LOOK = {
  set: 'viking',
  typeId: 1,
  record: { tribeId: 1, editName: 'viking hut' },
  stageLevels: [0],
};

/** A schema-valid TerrainPattern row; cases override `patternId` to make its representative pick dangle. */
function terrainPattern(): Record<string, unknown> {
  return {
    typeId: 0,
    family: 'land',
    patternId: 1,
    logicType: 0,
    texture: 'text_000.pcx',
    coordsA: [0, 0, 1, 0, 0, 1],
    coordsB: [1, 1, 1, 0, 0, 1],
  };
}

/** Build a set from `base()` with the given top-level tables replaced, then parse+validate it. */
function parseWith(overrides: Record<string, unknown>): void {
  parseContentSet({ ...base(), ...overrides });
}

describe('validateCrossReferences', () => {
  it('refuses a weapon class, a stage or a sex in a post or a rule row, and keeps a hero in a rule row', () => {
    const jobs = [
      { typeId: 1, id: 'soldier', plays: { profession: 1 } },
      { typeId: 2, id: 'soldier_bow', plays: { profession: 1, armed: true } },
      { typeId: 3, id: 'hero', plays: { profession: 3, hero: 1 } },
      { typeId: 4, id: 'heroine', plays: { profession: 3, hero: 2 } },
    ];
    const heroes = [
      { typeId: 1, id: 'unarmed', playedJob: 3 },
      { typeId: 2, id: 'xena', playedJob: 4, female: true },
    ];
    const tower = (post: Record<string, number>) => ({
      typeId: 1,
      id: 'tower',
      kind: 'tower',
      workers: [post],
    });
    const need = (targetId: number) => ({ requirement: 'need', target: 'job', targetId, amount: 5 });
    const tribe = (rules: Record<string, unknown>) => ({
      typeId: 1,
      id: 'viking',
      kind: 'civilization',
      ...rules,
    });
    // The bow class is armed with good 1.
    const weapons = [{ typeId: 1, id: 'bow', tribeType: 1, jobType: 2, goodType: 1 }];
    const set = (overrides: Record<string, unknown>) => parseWith({ jobs, heroes, weapons, ...overrides });
    expect(() => set({ buildings: [tower({ jobType: 2, count: 3 })] })).toThrow(
      /building "tower" posts folded jobType 2/,
    );
    expect(() => set({ buildings: [tower({ jobType: 1, count: 3, weaponGood: UNKNOWN })] })).toThrow(
      /posts a holder of unknown weapon goodType 99/,
    );
    expect(() =>
      set({ tribes: [tribe({ jobEnables: [{ jobType: 2, kind: 'job', targetId: 1 }] })] }),
    ).toThrow(/jobEnables-edge 2 -> job 1 names a folded job/);
    expect(() => set({ tribes: [tribe({ jobRequirements: [need(2)] })] })).toThrow(
      /needforjob names folded jobType 2/,
    );
    expect(() =>
      set({
        buildings: [tower({ jobType: 1, count: 3, weaponGood: 1 })],
        tribes: [tribe({ jobRequirements: [need(4)] })],
      }),
    ).not.toThrow();
  });

  it('refuses a fold no person is played as, and a post good that plays its holder as no class', () => {
    const jobs = [
      { typeId: 1, id: 'civilian', plays: { profession: 1 } },
      { typeId: 2, id: 'woman', plays: { profession: 1, female: true } },
      { typeId: 3, id: 'soldier', plays: { profession: 3 } },
      { typeId: 4, id: 'soldier_bow', plays: { profession: 3, armed: true } },
      { typeId: 5, id: 'hero', plays: { profession: 5, hero: 1 } },
    ];
    const heroes = [{ typeId: 1, id: 'unarmed', playedJob: 5 }];
    const bow = { typeId: 1, id: 'bow', tribeType: 1, jobType: 4, goodType: 1 };
    const tower = (post: Record<string, number>) => ({
      typeId: 1,
      id: 'tower',
      kind: 'tower',
      workers: [post],
    });
    const set = (overrides: Record<string, unknown>) =>
      parseWith({ jobs, heroes, weapons: [bow], ...overrides });
    const withJob = (job: Record<string, unknown>) => set({ jobs: [...jobs, job] });
    expect(() => withJob({ typeId: 6, id: 'girl', plays: { profession: 2, stage: 'child' } })).toThrow(
      /job "girl" plays profession jobType 2, which is folded/,
    );
    expect(() => withJob({ typeId: 6, id: 'lady', plays: { profession: 1, female: true } })).toThrow(
      /job "lady" folds the profession, stage and sex job "woman" folds/,
    );
    expect(() =>
      withJob({ typeId: 6, id: 'young_hero', plays: { profession: 5, hero: 1, stage: 'child' } }),
    ).toThrow(/job "young_hero" folds more than one of a hero, an armed class and a stage or sex/);
    expect(() =>
      withJob({ typeId: 6, id: 'armed_hero', plays: { profession: 5, hero: 1, armed: true } }),
    ).toThrow(/job "armed_hero" folds more than one/);
    expect(() => withJob({ typeId: 6, id: 'soldier_axe', plays: { profession: 3, armed: true } })).toThrow(
      /job "soldier_axe" is an armed class no weapon row arms with a good/,
    );
    expect(() => set({ buildings: [tower({ jobType: 1, count: 1, weaponGood: 1 })] })).toThrow(
      /building "tower" posts weapon goodType 1 beside jobType 1, which takes no arms/,
    );
    expect(() => set({ buildings: [tower({ jobType: 3, count: 1, weaponGood: 0 })] })).toThrow(
      /building "tower" posts weapon goodType 0, which arms no class of jobType 3/,
    );
    expect(() => set({ buildings: [tower({ jobType: 3, count: 1, weaponGood: 1 })] })).not.toThrow();
  });

  it('requires a natural weapon to resolve within its own tribe', () => {
    const tribe = {
      typeId: 5,
      id: 'monster',
      kind: 'monster',
      naturalWeaponType: 1,
      monster: { forms: [{ jobType: 1, species: 'monster' }] },
    };
    const foreignWeapon = { typeId: 1, id: 'other claw', tribeType: 6 };
    const species = [{ typeId: 1, id: 'monster', tribe: 5, playedJob: 1, fights: true }];
    expect(() => parseWith({ tribes: [tribe], species, weapons: [foreignWeapon] })).toThrow(
      /tribe "monster" naturalWeaponType 1 has no scoped weapon/,
    );
    expect(() =>
      parseWith({ tribes: [tribe], species, weapons: [{ ...foreignWeapon, tribeType: 5 }] }),
    ).not.toThrow();
  });
  /**
   * One dangling-reference case per row: `overrides` replaces the named tables in `base()` so the set
   * exercises exactly one rule, and `error` is the message that rule must throw. Grouped by the entity
   * family the bad reference lives on.
   */
  const REJECT_CASES: { name: string; overrides: Record<string, unknown>; error: RegExp }[] = [
    // goods
    {
      name: 'a production input naming an unknown good',
      overrides: {
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: 1, id: 'wood', productionInputs: [{ goodType: UNKNOWN, amount: 1 }] },
        ],
      },
      error: /good "wood" consumes unknown input goodType 99/,
    },
    {
      name: 'an unknown landscapeType on a good',
      overrides: {
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: 1, id: 'wood', landscapeType: UNKNOWN },
        ],
      },
      error: /good "wood" references unknown landscape typeId 99/,
    },
    {
      name: 'an unknown landscape id in a gathering stage',
      overrides: {
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: 1, id: 'wood', gathering: { harvest: UNKNOWN } },
        ],
      },
      error: /good "wood" gathering harvest references unknown landscape typeId 99/,
    },
    // buildings
    {
      name: 'a worker slot naming an unknown job',
      overrides: {
        buildings: [{ typeId: 1, id: 'shed', kind: 'workplace', workers: [{ jobType: UNKNOWN, count: 1 }] }],
      },
      error: /building "shed" references unknown jobType 99/,
    },
    {
      name: 'a stock slot naming an unknown good',
      overrides: {
        buildings: [{ typeId: 1, id: 'shed', kind: 'storage', stock: [{ goodType: UNKNOWN, capacity: 1 }] }],
      },
      error: /building "shed" references unknown goodType 99/,
    },
    {
      name: 'an unknown produced good',
      overrides: { buildings: [{ typeId: 1, id: 'shed', kind: 'workplace', produces: [UNKNOWN] }] },
      error: /building "shed" produces unknown goodType 99/,
    },
    {
      name: 'an unknown construction good',
      overrides: {
        buildings: [
          { typeId: 1, id: 'shed', kind: 'workplace', construction: [{ goodType: UNKNOWN, amount: 1 }] },
        ],
      },
      error: /building "shed" construction needs unknown goodType 99/,
    },
    {
      name: 'an unknown good in a recipe',
      overrides: {
        buildings: [
          {
            typeId: 1,
            id: 'shed',
            kind: 'workplace',
            recipes: [{ inputs: [{ goodType: UNKNOWN, amount: 1 }], outputs: [] }],
          },
        ],
      },
      error: /building "shed" recipe references unknown goodType 99/,
    },
    {
      name: 'a self-filling house that also carries a recipe',
      overrides: {
        buildings: [
          {
            typeId: 1,
            id: 'well',
            kind: 'workplace',
            refillsOwnStock: true,
            produces: [1],
            recipes: [{ inputs: [], outputs: [{ goodType: 1, amount: 1 }] }],
          },
        ],
      },
      error: /building "well" refills its own stock and also carries a recipe/,
    },
    // tribes
    {
      name: 'an atomic binding naming an unknown job',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            atomicBindings: [{ jobType: UNKNOWN, atomicId: 24, animation: 'a' }],
          },
        ],
      },
      error: /tribe "viking" binds atomic 24 to unknown jobType 99/,
    },
    {
      name: 'a jobEnables edge with an unknown enabling job',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: UNKNOWN, kind: 'good', targetId: 1 }],
          },
        ],
      },
      error: /tribe "viking" jobEnables-edge has unknown jobType 99/,
    },
    {
      name: 'a jobEnables good target that does not resolve',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: 1, kind: 'good', targetId: UNKNOWN }],
          },
        ],
      },
      error: /tribe "viking" job 1 enables unknown goodType 99/,
    },
    {
      name: 'a jobEnables house target that does not resolve',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: 1, kind: 'house', targetId: UNKNOWN }],
          },
        ],
      },
      error: /tribe "viking" job 1 enables unknown buildingType 99/,
    },
    {
      name: 'a jobEnables job target that does not resolve',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: 1, kind: 'job', targetId: UNKNOWN }],
          },
        ],
      },
      error: /tribe "viking" job 1 enables unknown jobType 99/,
    },
    {
      name: 'a jobEnables vehicle target that does not resolve',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: 1, kind: 'vehicle', targetId: UNKNOWN }],
          },
        ],
      },
      error: /tribe "viking" job 1 enables unknown vehicleType 99/,
    },
    // building looks
    {
      name: 'a look of an unknown set',
      overrides: { buildingLooks: [{ ...BUILDING_LOOK, set: 'atlantis' }], ...BUILDING_LOOK_ROWS },
      error: /building look atlantis\/1 names unknown set/,
    },
    {
      name: 'a look whose record does not draw its type at one of its stages',
      overrides: { buildingLooks: [{ ...BUILDING_LOOK, stageLevels: [0, 1] }], ...BUILDING_LOOK_ROWS },
      error: /building look viking\/1: record "viking hut" of tribe 1 does not draw it at level 1/,
    },
    {
      name: 'a set without a look of the tier its look upgrades to',
      overrides: {
        ...BUILDING_LOOK_ROWS,
        buildings: [
          { typeId: 1, id: 'hut', kind: 'home', upgradeTarget: 2 },
          { typeId: 2, id: 'hall', kind: 'home' },
        ],
        buildingLooks: [BUILDING_LOOK],
      },
      error: /building set "viking" upgrades type 1 to 2 but has no look of it/,
    },
    {
      name: 'a tribe building with an unknown set',
      overrides: {
        ...BUILDING_LOOK_ROWS,
        tribes: [{ typeId: 1, id: 'viking', kind: 'civilization', buildingSet: 'atlantis' }],
      },
      error: /tribe "viking" builds with unknown set "atlantis"/,
    },
    // vehicles
    {
      name: 'a vehicle admitting an unknown passenger job',
      overrides: {
        vehicles: [{ typeId: 5, id: 'cart', jobId: 54, hitpoints: 3000, passengerJobs: [1, UNKNOWN] }],
      },
      error: /vehicle "cart" admits unknown passenger jobType 99/,
    },
    {
      name: 'a vehicle naming an unknown commander job',
      overrides: {
        vehicles: [
          { typeId: 5, id: 'cart', jobId: 54, hitpoints: 3000, passengerJobs: [1], commanderJob: UNKNOWN },
        ],
      },
      error: /vehicle "cart" names unknown commander jobType 99/,
    },
    {
      name: 'a vehicle transforming into an unknown vehicle',
      overrides: {
        vehicles: [
          { typeId: 6, id: 'cart_no_ox', jobId: 55, hitpoints: 1000, transformVehicleType: UNKNOWN },
        ],
      },
      error: /vehicle "cart_no_ox" transforms into unknown vehicleType 99/,
    },
    {
      name: 'a vehicle yard spawning an unknown vehicle',
      overrides: { buildings: [{ typeId: 46, id: 'catapult', kind: 'vehicle', vehicleType: UNKNOWN }] },
      error: /building "catapult" spawns unknown vehicleType 99/,
    },
    {
      name: 'a vehicle good opening an unknown house',
      overrides: { goods: [{ typeId: 63, id: 'catapult', vehicleHouse: UNKNOWN }] },
      error: /good "catapult" opens unknown vehicle house buildingType 99/,
    },
    {
      name: 'a job requirement naming an unknown job target',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobRequirements: [{ requirement: 'need', target: 'job', targetId: UNKNOWN, amount: 1 }],
          },
        ],
      },
      error: /tribe "viking" needforjob requires unknown jobType 99/,
    },
    {
      name: 'a job requirement naming an unknown good target',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobRequirements: [{ requirement: 'need', target: 'good', targetId: UNKNOWN, amount: 1 }],
          },
        ],
      },
      error: /tribe "viking" needforgood requires unknown goodType 99/,
    },
    {
      name: 'a schooling requirement naming an unknown good target',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobRequirements: [{ requirement: 'train', target: 'good', targetId: UNKNOWN, amount: 1 }],
          },
        ],
      },
      error: /tribe "viking" trainforgood requires unknown goodType 99/,
    },
    // equipment
    {
      name: 'a weapon naming an unknown wielding job',
      overrides: { weapons: [{ typeId: 1, id: 'axe', jobType: UNKNOWN }] },
      error: /weapon "axe" references unknown jobType 99/,
    },
    {
      name: 'a weapon naming an unknown good',
      overrides: { weapons: [{ typeId: 1, id: 'axe', goodType: UNKNOWN }] },
      error: /weapon "axe" references unknown goodType 99/,
    },
    {
      name: 'an armor naming an unknown good',
      overrides: { armor: [{ typeId: 1, id: 'mail', goodType: UNKNOWN }] },
      error: /armor "mail" references unknown goodType 99/,
    },
    // landscape
    {
      name: 'a landscapeGfx logicType that does not resolve',
      overrides: { landscapeGfx: [{ index: 0, editName: 'tree', logicType: 5 }] },
      error: /landscapeGfx "tree" references unknown landscape typeId 5/,
    },
    {
      name: 'a landscapeGfx transition to an absent record',
      overrides: { landscapeGfx: [{ index: 0, editName: 'tree', cutTarget: UNKNOWN }] },
      error: /landscapeGfx "tree" transitions to unknown landscapeGfx index 99/,
    },
    {
      name: 'a landscape group placing an absent graphic',
      overrides: {
        landscapeGfx: [{ index: 0, editName: 'tree' }],
        landscapeGroups: [{ name: 'Trees', items: [{ graphic: 'bush', level: 1, weight: 1 }] }],
      },
      error: /landscape group "Trees" places unknown landscapeGfx "bush"/,
    },
    // gathering pipeline
    {
      name: 'a pipeline naming an unknown good',
      overrides: { gatheringPipeline: [{ goodType: UNKNOWN, goodId: 'ghost' }] },
      error: /gatheringPipeline good "ghost" references unknown goodType 99/,
    },
    {
      name: 'a pipeline stage naming an unknown landscape type',
      overrides: {
        gatheringPipeline: [
          { goodType: 1, goodId: 'wood', harvest: { landscapeType: UNKNOWN, gfxIndices: [] } },
        ],
      },
      error: /gatheringPipeline good "wood" harvest references unknown landscape typeId 99/,
    },
    {
      name: 'a pipeline stage naming an unknown landscapeGfx index',
      overrides: {
        landscape: [{ typeId: 0, id: 'grass' }],
        gatheringPipeline: [
          { goodType: 1, goodId: 'wood', harvest: { landscapeType: 0, gfxIndices: [UNKNOWN] } },
        ],
      },
      error: /gatheringPipeline good "wood" harvest references unknown landscapeGfx index 99/,
    },
    // terrain patterns
    {
      name: 'a terrainPattern whose representative pick is absent from the pattern table',
      overrides: {
        gfxPatterns: [{ id: 1 }],
        terrainPatterns: [{ ...terrainPattern(), patternId: UNKNOWN }],
      },
      error: /terrainPattern for typeId 0 references unknown patternId 99/,
    },
    // jobs
    {
      name: 'a job inheriting from an unknown base job',
      overrides: { jobs: [{ typeId: 1, id: 'chopper', baseJob: UNKNOWN }] },
      error: /job "chopper" references unknown base jobType 99/,
    },
    {
      name: 'a base-job chain that closes a cycle',
      overrides: {
        jobs: [
          { typeId: 1, id: 'chopper', baseJob: 2 },
          { typeId: 2, id: 'hauler', baseJob: 1 },
        ],
      },
      error: /job "chopper" sits on a base jobType cycle through 1/,
    },
    {
      name: 'a job naming itself as its base job',
      overrides: { jobs: [{ typeId: 1, id: 'chopper', baseJob: 1 }] },
      error: /job "chopper" sits on a base jobType cycle through 1/,
    },
    // person lanes
    {
      name: 'a job played for an unknown profession',
      overrides: { jobs: [{ typeId: 1, id: 'chopper', plays: { profession: UNKNOWN } }] },
      error: /job "chopper" plays unknown profession jobType 99/,
    },
    {
      name: 'a hero played as a job that does not play him',
      overrides: { heroes: [{ typeId: 1, id: 'siegfried', playedJob: 1 }] },
      error: /hero "siegfried" is played as job "chopper", which does not play him/,
    },
    {
      name: 'a species of a tribe that is no monster tribe',
      overrides: {
        tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
        species: [{ typeId: 1, id: 'werewolf', tribe: 1, playedJob: 1, fights: true }],
      },
      error: /species "werewolf" is of tribe 1, which is no monster tribe/,
    },
    {
      name: 'a monster tribe without forms',
      overrides: { tribes: [{ typeId: 5, id: 'werewolf', kind: 'monster' }] },
      error: /tribe "werewolf" is of kind monster without monster forms/,
    },
    {
      name: 'a form played as a job its tribe does not allow',
      overrides: {
        tribes: [
          {
            typeId: 5,
            id: 'werewolf',
            kind: 'monster',
            permissions: { job: [0], house: [], good: [] },
            monster: { forms: [{ jobType: 1, species: 'werewolf' }] },
          },
        ],
      },
      error: /tribe "werewolf" plays species "werewolf" as jobType 1, which it does not allow/,
    },
    {
      name: 'two species of one name',
      overrides: {
        tribes: [
          { typeId: 5, id: 'werewolf', kind: 'monster', monster: { forms: [{ jobType: 1, species: 'w' }] } },
        ],
        species: [
          { typeId: 1, id: 'w', tribe: 5, playedJob: 1, fights: true },
          { typeId: 2, id: 'w', tribe: 5, playedJob: 1, fights: true },
        ],
      },
      error: /species "w" is named twice/,
    },
    {
      name: 'a monster tribe that allows houses',
      overrides: {
        tribes: [
          {
            typeId: 5,
            id: 'werewolf',
            kind: 'monster',
            permissions: { job: [1], house: [1], good: [] },
            monster: { forms: [{ jobType: 1, species: 'werewolf' }] },
          },
        ],
      },
      error: /tribe "werewolf" is a monster tribe that allows houses/,
    },
    {
      name: 'two forms of one tribe played as one job',
      overrides: {
        tribes: [
          {
            typeId: 5,
            id: 'weresnake',
            kind: 'monster',
            monster: {
              forms: [
                { jobType: 1, species: 'weresnake' },
                { jobType: 1, species: 'weresnake_lion' },
              ],
            },
          },
        ],
      },
      error: /tribe "weresnake" plays two forms as jobType 1/,
    },
    {
      name: 'a form without a species row',
      overrides: {
        tribes: [
          { typeId: 5, id: 'werewolf', kind: 'monster', monster: { forms: [{ jobType: 1, species: 'w' }] } },
        ],
      },
      error: /tribe "werewolf" plays species "w", which has no row/,
    },
    {
      name: 'a species row played as another job than its form',
      overrides: {
        tribes: [
          { typeId: 5, id: 'werewolf', kind: 'monster', monster: { forms: [{ jobType: 1, species: 'w' }] } },
        ],
        species: [{ typeId: 1, id: 'w', tribe: 5, playedJob: 0, fights: true }],
      },
      error: /species "w" is played as jobType 0, its form as 1/,
    },
    {
      name: "a species row without its tribe's rules",
      overrides: {
        tribes: [
          {
            typeId: 5,
            id: 'werewolf',
            kind: 'monster',
            monster: { hide: true, forms: [{ jobType: 1, species: 'w' }] },
          },
        ],
        species: [{ typeId: 1, id: 'w', tribe: 5, playedJob: 1, fights: true }],
      },
      error: /species "w" has hide other than its tribe's/,
    },
    // job experience
    {
      name: 'an experience track naming an unknown job',
      overrides: { jobExperience: [{ typeId: 1, id: 'chop_xp', jobType: UNKNOWN, goodTypes: [] }] },
      error: /jobExperience "chop_xp" references unknown jobType 99/,
    },
    {
      name: 'a good-specific experience track naming an unknown good',
      overrides: { jobExperience: [{ typeId: 1, id: 'chop_xp', jobType: 1, goodTypes: [UNKNOWN] }] },
      error: /jobExperience "chop_xp" references unknown goodType 99/,
    },
    // cadaver chain
    {
      name: 'cadaver stages whose goods carry differing harvest atomics',
      overrides: {
        goods: [
          { typeId: 1, id: 'leather', atomics: { harvest: 33 } },
          { typeId: 2, id: 'meat', atomics: { harvest: 34 } },
        ],
        landscape: CADAVER_STAGES,
      },
      error: /cadaver stages yield goods with differing harvest atomics/,
    },
    {
      name: 'a cadaver stage yielding a good with no harvest atomic',
      overrides: {
        goods: [
          { typeId: 1, id: 'leather', atomics: { harvest: 33 } },
          { typeId: 2, id: 'meat' },
        ],
        landscape: CADAVER_STAGES,
      },
      error: /cadaver stage yields good "meat" with no harvest atomic/,
    },
  ];

  it.each(REJECT_CASES)('rejects $name', ({ overrides, error }) => {
    expect(() => parseWith(overrides)).toThrow(error);
  });

  /** The minimal valid set plus the deliberate carve-outs - these must NOT throw. */
  const ACCEPT_CASES: { name: string; overrides: Record<string, unknown> }[] = [
    { name: 'a minimal internally-consistent set', overrides: {} },
    {
      name: 'a base-job chain several deep that terminates',
      overrides: {
        jobs: [
          { typeId: 0, id: 'idle' },
          { typeId: 1, id: 'chopper', baseJob: 0 },
          { typeId: 2, id: 'hauler', baseJob: 1 },
        ],
      },
    },
    {
      name: 'a jobEnables vehicle target that resolves against the vehicle table (carve-out)',
      overrides: {
        vehicles: [{ typeId: 5, id: 'cart', jobId: 54, hitpoints: 3000 }],
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobEnables: [{ jobType: 1, kind: 'vehicle', targetId: 5 }],
          },
        ],
      },
    },
    {
      name: 'a vehicle whose own job id is not in the job table (carve-out - jobId is not resolved)',
      overrides: { vehicles: [{ typeId: 5, id: 'cart', jobId: 54, hitpoints: 3000, passengerJobs: [1] }] },
    },
    {
      name: 'a vehicle good paired with the yard that spawns its vehicle',
      overrides: {
        goods: [{ typeId: 63, id: 'catapult', vehicleHouse: 46 }],
        buildings: [{ typeId: 46, id: 'catapult', kind: 'vehicle', vehicleType: 5 }],
        vehicles: [{ typeId: 5, id: 'catapult', jobId: 54, hitpoints: 3000 }],
      },
    },
    {
      name: 'a wide-id experienceTypes id (carve-out - experienceTypes ids are not resolved)',
      overrides: {
        tribes: [
          {
            typeId: 1,
            id: 'viking',
            kind: 'civilization',
            jobRequirements: [
              { requirement: 'train', target: 'good', targetId: 1, amount: 1, experienceTypes: [777] },
            ],
          },
        ],
      },
    },
    {
      name: 'a dangling terrainPattern pick when the pattern table is not carried (check skipped)',
      overrides: { terrainPatterns: [{ ...terrainPattern(), patternId: UNKNOWN }] },
    },
  ];

  it.each(ACCEPT_CASES)('accepts $name', ({ overrides }) => {
    expect(() => parseWith(overrides)).not.toThrow();
  });

  it('reports every failure at once, in table order (goods before buildings)', () => {
    let message = '';
    try {
      parseContentSet({
        ...base(),
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: 1, id: 'wood', productionInputs: [{ goodType: UNKNOWN, amount: 1 }] },
        ],
        buildings: [{ typeId: 1, id: 'shed', kind: 'workplace', workers: [{ jobType: UNKNOWN, count: 1 }] }],
      });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/Content cross-reference validation failed:/);
    const goodAt = message.indexOf('good "wood" consumes');
    const buildingAt = message.indexOf('building "shed" references');
    expect(goodAt).toBeGreaterThanOrEqual(0);
    expect(buildingAt).toBeGreaterThan(goodAt);
  });
});

it.each([
  { house: UNKNOWN, jobs: [], goods: [], error: /unknown buildingType 99/ },
  { house: 1, jobs: [UNKNOWN], goods: [], error: /requires unknown jobType 99/ },
  { house: 1, jobs: [], goods: [UNKNOWN], error: /requires unknown goodType 99/ },
])('rejects dangling technology prerequisites: $error', ({ error, ...requirement }) => {
  expect(() =>
    parseWith({
      buildings: [{ typeId: 1, id: 'workshop', kind: 'workplace' }],
      tribes: [{ typeId: 1, id: 'viking', kind: 'civilization', technology: { houses: [requirement] } }],
    }),
  ).toThrow(error);
});

describe('human palette references', () => {
  const RAMP = '0'.repeat(96);
  const BASE = '0'.repeat(1536);
  const lane = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    bases: { test_human_00: BASE },
    ramps: { 'player 00': RAMP },
    recipes: [
      { name: 'player_00', patches: [{ band: 10, source: { kind: 'ramp', ramp: 'player 00' }, weight: 10 }] },
    ],
    players: [{ player: 0, male: 'player_00', female: 'player_00' }],
    armorRecipes: ['player_00'],
    cartRecipes: { handcart: 'player_00', oxcart: 'player_00' },
    jobChanges: [{ tribe: 1, job: 1, recipe: 'player_00' }],
    goodRecipes: [],
    ...overrides,
  });
  const look = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    tribe: 1,
    job: 1,
    body: 'cr_hum_body_00.bmd',
    bodyPalette: 'test_human_00',
    randomPalettes: ['player_00'],
    ...overrides,
  });

  it('accepts a lane whose every name resolves, and a synthetic set without one', () => {
    expect(() => parseWith({ humanPalettes: lane(), jobGraphics: [look()] })).not.toThrow();
    expect(() => parseWith({ jobGraphics: [look({ randomPalettes: ['absent'] })] })).not.toThrow();
    // A look may roll a name no recipe carries; the original rolls it as an empty recipe.
    expect(() =>
      parseWith({ humanPalettes: lane(), jobGraphics: [look({ randomPalettes: ['absent'] })] }),
    ).not.toThrow();
  });

  it.each([
    [{ humanPalettes: lane({ ramps: {} }) }, /recipe "player_00" names unknown ramp "player 00"/],
    [
      { humanPalettes: lane({ armorRecipes: ['absent'] }) },
      /armor tier 0 names unknown palette recipe "absent"/,
    ],
    [
      { humanPalettes: lane({ jobChanges: [{ tribe: 1, job: 2, recipe: 'absent' }] }) },
      /job change 1\/2 names unknown palette recipe "absent"/,
    ],
    [
      { humanPalettes: lane({ goodRecipes: [{ good: UNKNOWN, recipe: 'player_00' }] }) },
      /good palette recipe "player_00" names unknown good 99/,
    ],
    [
      { humanPalettes: lane({ goodRecipes: [{ good: UNKNOWN, recipe: 'absent' }] }) },
      /good 99 names unknown palette recipe "absent"/,
    ],
    [
      { humanPalettes: lane(), jobGraphics: [look({ headPalette: 'absent' })] },
      /job graphics 1\/1 names unknown base palette "absent"/,
    ],
  ])('rejects a dangling name: %#', (overrides, error) => {
    expect(() => parseWith(overrides)).toThrow(error);
  });
});

describe('attack alert references', () => {
  const VIKING = 1;
  const group = {
    name: 'Attack Alert Viking Field',
    sfx: [{ file: 'attack-alerts/viking/a.wav', params: [100] }],
  };
  const sounds = (alertGroup: string): Record<string, unknown> => ({
    staticGroups: [group],
    attackAlerts: [{ tribe: VIKING, front: 'units', group: alertGroup }],
  });

  it('accepts an alert naming a static group', () => {
    expect(() => parseWith({ sounds: sounds(group.name) })).not.toThrow();
  });

  it('rejects an alert naming no static group', () => {
    expect(() => parseWith({ sounds: sounds('Attack Alert Absent') })).toThrow(
      /attack alert 1\/units names unknown sound group "Attack Alert Absent"/,
    );
  });
});
