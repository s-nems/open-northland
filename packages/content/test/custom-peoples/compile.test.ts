import { ContentSet, IR_VERSION } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  buildableBuildingTypes,
  customBuildingSetId,
  resolveCustomPeoples,
} from '../../src/custom-peoples/compile.js';
import { buildingGraphicSource, settlerGraphicSources } from '../../src/custom-peoples/sources.js';
import type { ContentIr } from '../../src/ir/rows.js';
import { tribeLooks } from '../../src/settler-gfx/index.js';

const VIKING = 1;
const FRANK = 2;
const BOBS = 'data/engine2d/bin/bobs';

type FixtureIr = ContentIr & {
  readonly weapons?: readonly (NonNullable<ContentIr['weapons']>[number] & {
    readonly mainType?: number;
    readonly damage?: Readonly<Record<string, number>>;
  })[];
};

/** A small hand-built content set for the custom-peoples compiler; no generated content. */
function fixture(): { ir: FixtureIr; content: ContentSet } {
  const goods = [{ typeId: 5, id: 'wood' }];
  const jobs = [
    { typeId: 5, id: 'woman' },
    { typeId: 6, id: 'civilian' },
    { typeId: 31, id: 'soldier_unarmed' },
    { typeId: 32, id: 'soldier_spear_wooden' },
  ];
  const buildings = [
    { typeId: 10, id: 'work_well_00', kind: 'workplace' },
    { typeId: 11, id: 'home_level_00', kind: 'home' },
    { typeId: 12, id: 'work_brewery_00', kind: 'workplace' },
  ];
  const buildingSets = [
    { id: 'viking', nation: VIKING },
    { id: 'frank', nation: FRANK },
  ];
  const buildingLooks = [
    {
      set: 'viking',
      typeId: 10,
      record: { tribeId: VIKING, editName: 'viking well' },
      stageLevels: [0],
      hitpoints: 2000,
    },
    {
      set: 'viking',
      typeId: 11,
      record: { tribeId: VIKING, editName: 'viking home' },
      stageLevels: [0],
      hitpoints: 30000,
    },
    {
      set: 'viking',
      typeId: 12,
      record: { tribeId: VIKING, editName: 'viking brewery' },
      stageLevels: [0],
      hitpoints: 1500,
    },
    {
      set: 'frank',
      typeId: 10,
      record: { tribeId: FRANK, editName: 'frank well' },
      stageLevels: [0],
      hitpoints: 2100,
    },
    {
      set: 'frank',
      typeId: 11,
      record: { tribeId: FRANK, editName: 'frank home' },
      stageLevels: [0],
      hitpoints: 31000,
    },
  ];
  const buildingBobs = [
    {
      tribeId: VIKING,
      typeId: 10,
      level: 0,
      bmd: `${BOBS}/house_viking_well.bmd`,
      paletteName: 'house01',
      bobId: 0,
      editName: 'viking well',
    },
    {
      tribeId: VIKING,
      typeId: 11,
      level: 0,
      bmd: `${BOBS}/house_viking_home.bmd`,
      paletteName: 'house01',
      bobId: 0,
      editName: 'viking home',
    },
    {
      tribeId: FRANK,
      typeId: 10,
      level: 0,
      bmd: `${BOBS}/house_frank_well.bmd`,
      paletteName: 'house01',
      bobId: 0,
      editName: 'frank well',
    },
  ];
  const jobGraphics = [
    {
      tribe: VIKING,
      job: 6,
      body: `${BOBS}/cr_hum_body_00.bmd`,
      heads: [`${BOBS}/cr_hum_head_00.bmd`],
      randomPalettes: [],
    },
    {
      tribe: VIKING,
      job: 31,
      body: `${BOBS}/cr_hum_body_22.bmd`,
      shadowBody: `${BOBS}/cr_hum_body_22_s.bmd`,
      heads: [`${BOBS}/cr_hum_head_22.bmd`],
      randomPalettes: [],
    },
    {
      tribe: FRANK,
      job: 6,
      body: `${BOBS}/cr_hum_body_30.bmd`,
      heads: [`${BOBS}/cr_hum_head_30.bmd`],
      randomPalettes: [],
    },
  ];
  const weapons = [
    {
      typeId: 2,
      id: 'fist',
      tribeType: VIKING,
      jobType: 31,
      mainType: 1,
      damage: { '0': 10 },
    },
    {
      typeId: 2,
      id: 'fist',
      tribeType: FRANK,
      jobType: 31,
      mainType: 1,
      damage: { '0': 10 },
    },
  ];
  const personalNames = [
    { id: 'viking-male', tribe: VIKING, sex: 'male' as const, names: ['Olaf', 'Sven'] },
    { id: 'viking-female', tribe: VIKING, sex: 'female' as const, names: ['Astrid', 'Freya'] },
    { id: 'frank-male', tribe: FRANK, sex: 'male' as const, names: ['Clovis', 'Pepin'] },
    { id: 'frank-female', tribe: FRANK, sex: 'female' as const, names: ['Berta', 'Adela'] },
  ];
  const tribes = [
    {
      typeId: VIKING,
      id: 'viking',
      name: 'Viking',
      kind: 'civilization' as const,
      buildingSet: 'viking',
      permissions: { job: [5, 6, 31, 32], house: [10, 11, 12], good: [5] },
    },
    {
      typeId: FRANK,
      id: 'frank',
      name: 'Frank',
      kind: 'civilization' as const,
      buildingSet: 'frank',
      permissions: { job: [5, 6, 31, 32], house: [10, 11, 12], good: [5] },
    },
  ];
  const content = ContentSet.parse({
    manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic-test-fixture' }, locale: 'eng' },
    goods,
    jobs,
    buildings,
    buildingSets,
    buildingLooks,
    buildingBobs,
    jobGraphics,
    weapons,
    personalNames,
    tribes,
  });
  const ir: FixtureIr = {
    goods,
    jobs,
    buildings,
    buildingSets,
    buildingLooks,
    buildingBobs,
    jobGraphics,
    weapons,
    tribes,
  };
  return { ir, content };
}

const { ir, content } = fixture();

describe('custom peoples compiler', () => {
  it('clones a base people, its soldier rows, name pools, job art and building looks', () => {
    const vikingTypes = buildableBuildingTypes(content, 'viking');
    expect(vikingTypes.length).toBeGreaterThan(1);
    const allowed = vikingTypes.slice(0, 2);
    const resolved = resolveCustomPeoples(ir, content, [
      {
        id: 'volk-1',
        typeId: 9001,
        name: 'Volk Eins',
        base: 'viking',
        names: { kind: 'source', tribe: 'frank' },
        settlerArt: { tribe: 'frank' },
        buildings: { allowed, looks: [] },
      },
    ]);
    expect(resolved.problems).toEqual([]);
    const tribe = resolved.ir.tribes?.find((row) => row.id === 'volk-1');
    expect(tribe?.typeId).toBe(9001);
    expect(tribe?.kind).toBe('civilization');
    expect(tribe?.buildingSet).toBe(customBuildingSetId({ id: 'volk-1', typeId: 9001 }));
    expect(tribe?.permissions?.house).toEqual(allowed);

    const set = customBuildingSetId({ id: 'volk-1', typeId: 9001 });
    const looks = resolved.ir.buildingLooks?.filter((look) => look.set === set) ?? [];
    expect(looks.map((look) => look.typeId)).toEqual(expect.arrayContaining(allowed));
    const vikingLook = ir.buildingLooks?.find((look) => look.set === 'viking' && look.typeId === allowed[0]);
    expect(looks.find((look) => look.typeId === allowed[0])?.record).toEqual(vikingLook?.record);

    expect(resolved.ir.jobGraphics?.some((row) => row.tribe === 9001)).toBe(true);
    const civilianBody = tribeLooks(resolved.ir, 9001).get('civilian')?.[0]?.bodyBmd;
    expect(civilianBody).toBe(tribeLooks(ir, 2).get('civilian')?.[0]?.bodyBmd);
    expect(civilianBody).not.toBe(tribeLooks(ir, 1).get('civilian')?.[0]?.bodyBmd);
    expect(resolved.ir.weapons?.some((row) => row.tribeType === 9001)).toBe(true);
    const pools = resolved.content?.personalNames.filter((pool) => pool.tribe === 9001) ?? [];
    expect(pools.map((pool) => pool.sex).sort()).toEqual(['female', 'male']);
    expect(pools.find((pool) => pool.sex === 'male')?.names.length).toBeGreaterThan(0);
  });

  it('compiles own names and is idempotent over its own output', () => {
    const people = {
      id: 'volk-2',
      typeId: 9002,
      name: 'Volk Zwei',
      base: 'viking' as const,
      names: { kind: 'own' as const, male: ['Arne'], female: ['Bera'] },
      settlerArt: { tribe: 'viking' },
      buildings: { allowed: buildableBuildingTypes(content, 'viking').slice(0, 1), looks: [] },
    };
    const once = resolveCustomPeoples(ir, content, [people]);
    expect(once.problems).toEqual([]);
    const twice = resolveCustomPeoples(once.ir, once.content, [people]);
    expect(twice.problems).toEqual([]);
    expect(twice.ir.tribes?.filter((row) => row.id === people.id)).toHaveLength(1);
    expect(twice.ir.buildingLooks?.filter((look) => look.set === customBuildingSetId(people))).toEqual(
      once.ir.buildingLooks?.filter((look) => look.set === customBuildingSetId(people)),
    );
    expect(twice.ir.weapons?.filter((row) => row.tribeType === people.typeId)).toEqual(
      once.ir.weapons?.filter((row) => row.tribeType === people.typeId),
    );
    expect(twice.content?.personalNames.filter((pool) => pool.tribe === people.typeId)).toEqual(
      once.content?.personalNames.filter((pool) => pool.tribe === people.typeId),
    );
    expect(twice.content?.personalNames.find((pool) => pool.id === 'volk-2-male')?.names).toEqual(['Arne']);
  });

  it('leaves out a people whose base or id does not exist in the content', () => {
    const resolved = resolveCustomPeoples(ir, content, [
      {
        id: 'broken',
        typeId: 9003,
        name: 'Broken',
        base: 'not-a-people',
        names: { kind: 'source', tribe: 'viking' },
        settlerArt: { tribe: 'viking' },
        buildings: { allowed: [], looks: [] },
      },
      {
        id: 'viking',
        typeId: 9004,
        name: 'Taken Id',
        base: 'viking',
        names: { kind: 'source', tribe: 'viking' },
        settlerArt: { tribe: 'viking' },
        buildings: { allowed: [], looks: [] },
      },
    ]);
    expect(resolved.problems.map((problem) => problem.code)).toEqual(['unknownBase', 'collision']);
    expect(resolved.ir.tribes?.some((row) => row.id === 'broken' || row.id === 'viking')).toBe(true);
    expect(resolved.ir.tribes?.filter((row) => row.id === 'viking')).toHaveLength(1);
  });

  it('replaces matching settler graphics and keeps the base job layout', () => {
    const sources = settlerGraphicSources(ir, 'viking');
    const body = sources.find((source) => !source.shadow && source.file === 'cr_hum_body_22.bmd');
    const shadow = sources.find((source) => source.shadow && source.file === 'cr_hum_body_22_s.bmd');
    expect(body).toBeDefined();
    expect(shadow).toBeDefined();
    if (body === undefined || shadow === undefined) return;
    const allowed = buildableBuildingTypes(content, 'viking').slice(0, 1);
    const people = {
      id: 'volk-art',
      typeId: 9005,
      name: 'Volk Art',
      base: 'viking' as const,
      names: { kind: 'own' as const, male: ['Arne'], female: ['Bera'] },
      settlerArt: {
        graphics: [
          {
            asset: '42a1e3a0534c0883',
            source: body.file,
            palettes: [{ name: 'vik_baby_base', palette: 'AA==' }],
            shadow: false,
          },
          {
            asset: '6c4f7d50d9dfd0d8',
            source: shadow.file,
            palettes: [],
            shadow: true,
          },
        ],
      },
      buildings: { allowed, looks: [] },
    };
    const resolved = resolveCustomPeoples(ir, content, [people]);
    expect(resolved.problems).toEqual([]);
    const baseRows = (ir.jobGraphics ?? []).filter((row) => row.tribe === 1);
    const rows = (resolved.ir.jobGraphics ?? []).filter((row) => row.tribe === 9005);
    expect(rows).toHaveLength(baseRows.length);
    const remapped = rows.filter((row) => row.body.endsWith('custom/42a1e3a0534c0883.bmd'));
    expect(remapped.length).toBeGreaterThan(0);
    const shadowSources = baseRows.filter((row) => row.shadowBody?.endsWith('cr_hum_body_22_s.bmd'));
    expect(shadowSources.length).toBeGreaterThan(0);
    const rowsByJob = new Map(rows.map((row) => [row.job, row]));
    for (const sourceRow of shadowSources) {
      expect(rowsByJob.get(sourceRow.job)?.shadowBody).toBe('custom/6c4f7d50d9dfd0d8.bmd');
    }
    expect(rows.map((row) => row.job)).toEqual(baseRows.map((row) => row.job));
    const twice = resolveCustomPeoples(resolved.ir, resolved.content, [people]);
    expect(twice.problems).toEqual([]);
    expect(twice.ir.jobGraphics?.filter((row) => row.tribe === 9005)).toEqual(rows);
  });

  it('draws one job slot from another people or from custom files', () => {
    const frankTribe = content.tribes.find((row) => row.id === 'frank')?.typeId;
    const frankCivilian = (ir.jobGraphics ?? []).find((row) => row.job === 6 && row.tribe === frankTribe);
    expect(frankCivilian).toBeDefined();
    if (frankCivilian === undefined) return;
    const people = {
      id: 'volk-slots',
      typeId: 9007,
      name: 'Volk Slots',
      base: 'viking' as const,
      names: { kind: 'own' as const, male: ['Arne'], female: ['Bera'] },
      settlerArt: {
        slots: [
          { job: 6, part: 'body' as const, tribe: 'frank' },
          {
            job: 6,
            part: 'head' as const,
            graphics: [
              {
                asset: '42a1e3a0534c0883',
                source: 'cr_hum_head_00.bmd',
                palettes: [{ name: 'vik_base', palette: 'AA==' }],
                shadow: false,
              },
            ],
          },
        ],
      },
      buildings: { allowed: [], looks: [] },
    };
    const resolved = resolveCustomPeoples(ir, content, [people]);
    expect(resolved.problems).toEqual([]);
    const row = resolved.ir.jobGraphics?.find((candidate) => candidate.tribe === 9007 && candidate.job === 6);
    expect(row?.body).toBe(frankCivilian.body);
    expect(row?.heads).toEqual(['custom/42a1e3a0534c0883.bmd']);
    // The swapped heads are the living look the renderer picks, not only the IR row.
    expect(tribeLooks(resolved.ir, 9007).get('civilian')?.[0]?.headBmds).toEqual(['42a1e3a0534c0883']);
  });

  it('lets a pinned base slot override the legacy settler graphics of its job', () => {
    const people = {
      id: 'volk-pin',
      typeId: 9008,
      name: 'Volk Pin',
      base: 'viking' as const,
      names: { kind: 'own' as const, male: ['Arne'], female: ['Bera'] },
      settlerArt: {
        graphics: [
          {
            asset: '42a1e3a0534c0883',
            source: 'cr_hum_body_00.bmd',
            palettes: [{ name: 'test_human_00', palette: 'AA==' }],
            shadow: false,
          },
          {
            asset: '6c4f7d50d9dfd0d8',
            source: 'cr_hum_head_00.bmd',
            palettes: [{ name: 'test_human_00', palette: 'AA==' }],
            shadow: false,
          },
        ],
        slots: [
          { job: 6, part: 'body' as const },
          { job: 6, part: 'head' as const, tribe: 'frank' },
        ],
      },
      buildings: { allowed: [], looks: [] },
    };
    const resolved = resolveCustomPeoples(ir, content, [people]);
    expect(resolved.problems).toEqual([]);
    const row = resolved.ir.jobGraphics?.find((candidate) => candidate.tribe === 9008 && candidate.job === 6);
    const vikingRow = (ir.jobGraphics ?? []).find(
      (candidate) => candidate.tribe === 1 && candidate.job === 6,
    );
    const frankRow = (ir.jobGraphics ?? []).find((candidate) => candidate.tribe === 2 && candidate.job === 6);
    expect(row?.body).toBe(vikingRow?.body);
    expect(row?.heads).toEqual(frankRow?.heads);
    expect(
      resolved.ir.jobGraphics?.some(
        (candidate) =>
          candidate.tribe === 9008 && candidate.job === 6 && candidate.body.startsWith('custom/'),
      ),
    ).toBe(false);
  });

  it('clones a building for a custom graphic and remaps its matching .bmd rows', () => {
    const types = buildableBuildingTypes(content, 'viking');
    const typeId = types.find((type) => buildingGraphicSource(ir, 'viking', type) !== null);
    expect(typeId).toBeDefined();
    if (typeId === undefined) return;
    const source = buildingGraphicSource(ir, 'viking', typeId);
    expect(source).not.toBeNull();
    if (source === null) return;
    const people = {
      id: 'volk-build',
      typeId: 9006,
      name: 'Volk Build',
      base: 'viking' as const,
      names: { kind: 'own' as const, male: ['Arne'], female: ['Bera'] },
      settlerArt: { tribe: 'viking' as const },
      buildings: {
        allowed: [typeId],
        looks: [
          {
            typeId,
            custom: {
              asset: '42a1e3a0534c0883',
              source: source.file,
              palettes: [{ name: 'vik_house', palette: 'AA==' }],
              shadow: false,
            },
          },
        ],
      },
    };
    const resolved = resolveCustomPeoples(ir, content, [people]);
    expect(resolved.problems).toEqual([]);
    const set = customBuildingSetId(people);
    const look = resolved.ir.buildingLooks?.find((row) => row.set === set && row.typeId === typeId);
    expect(look?.record.tribeId).toBe(9006);
    const rows =
      resolved.ir.buildingBobs?.filter(
        (row) => row.tribeId === 9006 && row.typeId === typeId && row.editName === look?.record.editName,
      ) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.bmd === 'custom/42a1e3a0534c0883.bmd')).toBe(true);
    expect(rows.some((row) => !row.bmd.startsWith('custom/'))).toBe(false);
    expect((ir.buildingBobs ?? []).some((row) => row.bmd.startsWith('custom/'))).toBe(false);
    const twice = resolveCustomPeoples(resolved.ir, resolved.content, [people]);
    expect(twice.problems).toEqual([]);
    expect(twice.ir.buildingBobs?.filter((row) => row.tribeId === 9006)).toEqual(rows);
  });
});
