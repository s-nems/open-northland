import { describe, expect, it } from 'vitest';
import type { CifLine } from '../../../src/cif.js';
import {
  cifLinesToSections,
  extractLandscape,
  extractLandscapeGfx,
  extractLandscapeGroups,
  extractTrianglePatternTypes,
  parseIniSections,
} from '../../../src/ini.js';
import { LANDSCAPE_INI } from '../../fixtures/ini-sources.js';

describe('extractLandscape', () => {
  it('slugifies multi-word names and defaults walkable/buildable', () => {
    const land = extractLandscape(parseIniSections(LANDSCAPE_INI), {
      file: 'Data/logic/landscapetypes.ini',
      layer: 'base',
    });
    expect(land.map((l) => l.id)).toEqual([
      'hollow',
      'brine',
      'bramble',
      'bramble_fall',
      'snag',
      'reedpile',
      'wardline',
    ]);
    const brambleFall = land.find((l) => l.id === 'bramble_fall');
    expect(brambleFall).toMatchObject({ typeId: 14, id: 'bramble_fall', walkable: true, buildable: true });
  });

  it('captures the raw `name` and the `transition` tuples verbatim (semantics undecoded)', () => {
    const byId = new Map(
      extractLandscape(parseIniSections(LANDSCAPE_INI), { file: 'landscapetypes.ini' }).map((l) => [l.id, l]),
    );
    // The raw display name is kept alongside the slug id.
    expect(byId.get('bramble')).toMatchObject({ typeId: 13, name: 'bramble' });
    // Both `transition` lines survive in file order as raw int tuples - no field is interpreted.
    expect(byId.get('bramble')?.transitions).toEqual([
      [16, 13, 3, 1, 0],
      [21, 14, 3, 0, 0],
    ]);
    // A type with a single transition keeps it; a type with none defaults to [].
    expect(byId.get('snag')?.transitions).toEqual([[12, 15, 3, -1, 14]]);
    expect(byId.get('hollow')?.transitions).toEqual([]);
  });

  it('keeps a variable-arity transition tuple (the 2-int `mine` form) as-is', () => {
    const [mine] = extractLandscape(
      parseIniSections('[landscapetype]\ntype 12\nname "mud_mine"\ntransition 12 13\n'),
      { file: 'landscapetypes.ini' },
    );
    expect(mine?.transitions).toEqual([[12, 13]]);
  });

  it('extracts maximumValency and the placement/ownership flags (1/0 ints -> booleans)', () => {
    const byId = new Map(
      extractLandscape(parseIniSections(LANDSCAPE_INI), { file: 'landscapetypes.ini' }).map((l) => [l.id, l]),
    );
    // "hollow" carries the high valency and allowedoneverything; not on land/water.
    expect(byId.get('hollow')).toMatchObject({
      maxValency: 90,
      allowedOnLand: false,
      allowedOnWater: false,
      allowedOnEverything: true,
    });
    // "brine" sits on the land layer with allowedonwater explicitly 0 -> false.
    expect(byId.get('brine')).toMatchObject({
      maxValency: 4,
      allowedOnLand: true,
      allowedOnWater: false,
      allowedOnEverything: false,
    });
    // A wardline/gate sits on BOTH land and water (allowedonwater 1).
    expect(byId.get('wardline')).toMatchObject({
      maxValency: 2,
      allowedOnLand: true,
      allowedOnWater: true,
      playerIdAllowed: true,
    });
  });

  it('defaults maxValency to 0 and the flags to false when the source omits them', () => {
    const [only] = extractLandscape(parseIniSections('[landscapetype]\ntype 9\nname "bare"\n'), {
      file: 'landscapetypes.ini',
    });
    expect(only).toMatchObject({
      typeId: 9,
      maxValency: 0,
      allowedOnLand: false,
      allowedOnWater: false,
      allowedOnEverything: false,
      playerIdAllowed: false,
    });
  });
});

describe('extractTrianglePatternTypes', () => {
  // Mirrors Data/logic/trianglepatterntypes.cif as cifLinesToSections yields it: level-1
  // `trianglepatterntype` headers, level-2 lowercase props. The `water` record omits every "walk/build"
  // flag (absent -> false); `land` sets several to 1; a third record omits debugcolor (-> undefined).
  const lines: CifLine[] = [
    { level: 1, text: 'trianglepatterntype' },
    { level: 2, text: 'type 1' },
    { level: 2, text: 'iswater 1' },
    { level: 2, text: 'moveresistance 1' },
    { level: 2, text: 'debugname "water"' },
    { level: 2, text: 'debugcolor 0 98 115' },
    { level: 1, text: 'trianglepatterntype' },
    { level: 2, text: 'type 2' },
    { level: 2, text: 'humancanwalkon 1' },
    { level: 2, text: 'housecanbebuildon 1' },
    { level: 2, text: 'biocangrowon 1' },
    { level: 2, text: 'biocanplanton 1' },
    { level: 2, text: 'island 1' },
    { level: 2, text: 'moveresistance 2' },
    { level: 2, text: 'debugname "land"' },
    { level: 2, text: 'debugcolor 23 145 25' },
  ];

  it('maps [trianglepatterntype] to validated IR: flags as booleans, debugcolor as an RGB tuple', () => {
    const src = { file: 'Data/logic/trianglepatterntypes.cif', block: 'trianglepatterntype', layer: 'base' };
    expect(
      extractTrianglePatternTypes(cifLinesToSections(lines), {
        file: 'Data/logic/trianglepatterntypes.cif',
        layer: 'base',
      }),
    ).toEqual([
      {
        type: 1,
        debugName: 'water',
        isWater: true,
        humanCanWalkOn: false,
        houseCanBeBuildOn: false,
        bioCanGrowOn: false,
        bioCanPlantOn: false,
        island: false,
        moveResistance: 1,
        debugColor: [0, 98, 115],
        source: src,
      },
      {
        type: 2,
        debugName: 'land',
        isWater: false,
        humanCanWalkOn: true,
        houseCanBeBuildOn: true,
        bioCanGrowOn: true,
        bioCanPlantOn: true,
        island: true,
        moveResistance: 2,
        debugColor: [23, 145, 25],
        source: src,
      },
    ]);
  });

  it('defaults the flags to false, moveResistance to 0, and debugColor to undefined when omitted', () => {
    const [only] = extractTrianglePatternTypes(
      cifLinesToSections([
        { level: 1, text: 'trianglepatterntype' },
        { level: 2, text: 'type 6' },
        { level: 2, text: 'debugname "blocked"' },
      ]),
      { file: 'f.cif' },
    );
    expect(only).toEqual({
      type: 6,
      debugName: 'blocked',
      isWater: false,
      humanCanWalkOn: false,
      houseCanBeBuildOn: false,
      bioCanGrowOn: false,
      bioCanPlantOn: false,
      island: false,
      moveResistance: 0,
      debugColor: undefined,
      source: { file: 'f.cif', block: 'trianglepatterntype', layer: 'base' },
    });
  });

  it('throws on a [trianglepatterntype] missing its numeric `type`', () => {
    expect(() =>
      extractTrianglePatternTypes(
        cifLinesToSections([
          { level: 1, text: 'trianglepatterntype' },
          { level: 2, text: 'debugname "x"' },
        ]),
        { file: 'f.cif' },
      ),
    ).toThrow(/without a numeric `type`/);
  });
});

describe('extractLandscapeGfx', () => {
  // Mirrors the real [GfxLandscape] grammar (decrypted twin: EdytorByRemik/*.ini): a full palm record
  // with logic footprints + three per-state GfxFrames lines, and an animated wave record (loop
  // animation, no shadow lib). Records keep their 0-based position like extractPatterns.
  const lines: CifLine[] = [
    { level: 1, text: 'GfxLandscape' },
    { level: 2, text: 'EditName "palm 03"' },
    { level: 2, text: 'EditGroups "trees palm"' },
    { level: 2, text: 'LogicType 4' },
    { level: 2, text: 'LogicMaximumValency 3' },
    { level: 2, text: 'LogicIsWorkable 1' },
    { level: 2, text: 'LogicWalkBlockArea 3 0 0 1' },
    { level: 2, text: 'LogicBuildBlockArea 3 -1 -1 2' },
    { level: 2, text: 'LogicBuildBlockArea 3 -1 0 3' },
    { level: 2, text: 'LogicWorkArea 3 -1 -1 2' },
    { level: 2, text: 'LogicAdditionalAttachPointArea -4 -8 2' },
    {
      level: 2,
      text: 'GfxBobLibs "data\\engine2d\\bin\\bobs\\ls_trees.bmd" "data\\engine2d\\bin\\bobs\\ls_trees_s.bmd"',
    },
    { level: 2, text: 'GfxPalette "Tree03"' },
    { level: 2, text: 'GfxFrames 3 382 383' },
    { level: 2, text: 'GfxFrames 2 390 391' },
    { level: 2, text: 'GfxFrames 1 398 399' },
    { level: 2, text: 'GfxStatic 1' },
    { level: 2, text: 'GfxLoopAnimation 0' },
    { level: 2, text: 'GfxDynamicBackground 0' },
    { level: 1, text: 'GfxLandscape' },
    { level: 2, text: 'EditName "wave 02"' },
    { level: 2, text: 'EditGroups "misc_waves"' },
    { level: 2, text: 'LogicType 1' },
    { level: 2, text: 'LogicMaximumValency 1' },
    { level: 2, text: 'LogicIsWorkable 0' },
    { level: 2, text: 'GfxBobLibs "data\\engine2d\\bin\\bobs\\ls_water.bmd"' },
    { level: 2, text: 'GfxPalette "wave01"' },
    { level: 2, text: 'GfxFrames 1 130 131 132' },
    { level: 2, text: 'GfxStatic 0' },
    { level: 2, text: 'GfxLoopAnimation 1' },
    { level: 2, text: 'GfxDynamicBackground 1' },
    // A palette-less displacement record (the shore waves): its bobs are lift values, not colours.
    { level: 1, text: 'GfxLandscape' },
    { level: 2, text: 'EditName "fx wave"' },
    { level: 2, text: 'LogicType 1' },
    { level: 2, text: 'GfxBobLibs "data\\engine2d\\bin\\bobs\\test_effect.bmd"' },
    { level: 2, text: 'GfxFrames 1 1 2 3' },
    { level: 2, text: 'GfxStatic 0' },
    { level: 2, text: 'GfxLoopAnimation 1' },
    { level: 2, text: 'GfxUserFXMatrix 1' },
    { level: 2, text: 'GfxDynamicBackground 1' },
  ];

  it('maps [GfxLandscape] to validated IR: positional index, logic footprints, per-state frames, animation flags', () => {
    const records = extractLandscapeGfx(cifLinesToSections(lines), {
      file: 'Data/engine2d/inis/landscapes/landscapes.cif',
      layer: 'base',
    });
    const src = {
      file: 'Data/engine2d/inis/landscapes/landscapes.cif',
      block: 'GfxLandscape',
      layer: 'base',
    };
    expect(records).toEqual([
      {
        index: 0,
        editName: 'palm 03',
        editGroups: ['trees palm'],
        logicType: 4,
        maxValency: 3,
        isWorkable: true,
        walkBlockAreas: [[3, 0, 0, 1]],
        buildBlockAreas: [
          [3, -1, -1, 2],
          [3, -1, 0, 3],
        ],
        workAreas: [[3, -1, -1, 2]],
        attachAreas: [[-4, -8, 2]],
        bmd: 'data/engine2d/bin/bobs/ls_trees.bmd',
        shadowBmd: 'data/engine2d/bin/bobs/ls_trees_s.bmd',
        paletteName: 'tree03',
        frames: [
          { state: 3, bobIds: [382, 383] },
          { state: 2, bobIds: [390, 391] },
          { state: 1, bobIds: [398, 399] },
        ],
        isStatic: true,
        loopAnimation: false,
        dynamicBackground: false,
        userFxMatrix: false,
        source: src,
      },
      {
        index: 1,
        editName: 'wave 02',
        editGroups: ['misc_waves'],
        logicType: 1,
        maxValency: 1,
        isWorkable: false,
        walkBlockAreas: [],
        buildBlockAreas: [],
        workAreas: [],
        attachAreas: [],
        bmd: 'data/engine2d/bin/bobs/ls_water.bmd',
        shadowBmd: undefined,
        paletteName: 'wave01',
        frames: [{ state: 1, bobIds: [130, 131, 132] }],
        isStatic: false,
        loopAnimation: true,
        dynamicBackground: true,
        userFxMatrix: false,
        source: src,
      },
      {
        index: 2,
        editName: 'fx wave',
        editGroups: [],
        logicType: 1,
        maxValency: undefined,
        isWorkable: false,
        walkBlockAreas: [],
        buildBlockAreas: [],
        workAreas: [],
        attachAreas: [],
        bmd: 'data/engine2d/bin/bobs/test_effect.bmd',
        shadowBmd: undefined,
        paletteName: undefined,
        frames: [{ state: 1, bobIds: [1, 2, 3] }],
        isStatic: false,
        loopAnimation: true,
        dynamicBackground: true,
        userFxMatrix: true,
        source: src,
      },
    ]);
  });

  describe('GfxTransition', () => {
    const CUT = 11;
    const STAGE_END = 13;
    const GROWTH = 7;
    const record = (name: string, ...transitions: string[]): CifLine[] => [
      { level: 1, text: 'GfxLandscape' },
      { level: 2, text: `EditName "${name}"` },
      { level: 2, text: 'LogicType 1' },
      ...transitions.map((text) => ({ level: 2, text })),
    ];

    it('resolves the cut and stage-end kinds to the named records and skips the other kinds', () => {
      const records = extractLandscapeGfx(
        cifLinesToSections([
          ...record('fir 01', `GfxTransition ${GROWTH} "fir 01"`, `GfxTransition ${CUT} "fir 01 falling"`),
          ...record('tree trunk medium'),
          ...record('fir 01 falling', `GfxTransition ${STAGE_END} "tree trunk medium"`),
        ]),
        { file: 'f.cif' },
      );
      expect(records.map((r) => [r.editName, r.cutTarget, r.stageEndTarget])).toEqual([
        ['fir 01', 2, undefined],
        ['tree trunk medium', undefined, undefined],
        ['fir 01 falling', undefined, 1],
      ]);
    });

    it('fails the table on a name no record carries, matching case-sensitively', () => {
      expect(() =>
        extractLandscapeGfx(
          cifLinesToSections([
            ...record('skeleton_01', `GfxTransition ${STAGE_END} "Cadaver Human Bones01"`),
            ...record('cadaver human bones01'),
          ]),
          { file: 'f.cif' },
        ),
      ).toThrow(/"skeleton_01" GfxTransition 13 names no record "Cadaver Human Bones01"/);
    });

    it('fails the table on a kind given twice', () => {
      expect(() =>
        extractLandscapeGfx(
          cifLinesToSections([
            ...record('bush', `GfxTransition ${CUT} "a"`, `GfxTransition ${CUT} "b"`),
            ...record('a'),
            ...record('b'),
          ]),
          { file: 'f.cif' },
        ),
      ).toThrow(/"bush" repeats GfxTransition 11/);
    });
  });

  it('keeps a bob-less record in its positional slot (unlike the atlas work-list extractor)', () => {
    const marker: CifLine[] = [
      { level: 1, text: 'GfxLandscape' },
      { level: 2, text: 'EditName "logic marker"' },
      { level: 2, text: 'LogicType 1' },
      { level: 1, text: 'GfxLandscape' },
      { level: 2, text: 'EditName "second"' },
      { level: 2, text: 'LogicType 1' },
    ];
    const records = extractLandscapeGfx(cifLinesToSections(marker), { file: 'f.cif' });
    expect(records.map((r) => [r.index, r.editName, r.bmd])).toEqual([
      [0, 'logic marker', undefined],
      [1, 'second', undefined],
    ]);
  });
});

describe('extractLandscapeGroups', () => {
  const src = { file: 'Data/edit/randomgroups/random_groups_landscapes_edit_external.cif' };
  const groups = (text: string) => extractLandscapeGroups(parseIniSections(text), src);

  it('reads each group by its name, its items in file order, as the file spells them, without `IgnoreBlocks`', () => {
    const text = [
      '[rndGfxLandscapeCategoryNames]',
      'CategoryMain 1 "Resources"',
      '[rndGfxLandscapes]',
      'CategoryMain 1',
      'CategorySub 8',
      'GroupName "Shrubs"',
      'GroupItem "Shrub 01" 1 5',
      'GroupItem "shrub 01" 3 30',
      '[rndGfxLandscapes]',
      'IgnoreBlocks',
      'GroupName "Lone stone"',
      'GroupItem "stone 02" 2 1',
    ].join('\n');
    expect(groups(text)).toEqual([
      {
        name: 'Shrubs',
        items: [
          { graphic: 'Shrub 01', level: 1, weight: 5 },
          { graphic: 'shrub 01', level: 3, weight: 30 },
        ],
        source: { file: src.file, block: 'rndGfxLandscapes', layer: 'base' },
      },
      {
        name: 'Lone stone',
        items: [{ graphic: 'stone 02', level: 2, weight: 1 }],
        source: { file: src.file, block: 'rndGfxLandscapes', layer: 'base' },
      },
    ]);
  });

  it('fails on a group without a name or an item, and on an item of another shape', () => {
    expect(() => groups('[rndGfxLandscapes]\nGroupItem "stone 02" 1 1')).toThrow(/has no GroupName/);
    expect(() => groups('[rndGfxLandscapes]\nGroupName "Empty"')).toThrow(/"Empty" places nothing/);
    expect(() => groups('[rndGfxLandscapes]\nGroupName "Short"\nGroupItem "stone 02" 1')).toThrow(
      /"Short" has a GroupItem of another shape/,
    );
  });
});
