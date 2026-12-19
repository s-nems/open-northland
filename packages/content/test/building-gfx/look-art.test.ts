import { describe, expect, it } from 'vitest';
import { bindLookArt, type LookSource, lookPages, lookRows } from '../../src/building-gfx/look-art.js';
import type { BuildingBobRow, ConstructionLayerRow, ContentIr } from '../../src/ir/rows.js';

const VIKING = 1;
const FRANK = 2;
const HOME = 2;
const NEXT_TIER = 3;
const HOME_RECORD = 'viking home';
/** The default building family's page draws by bare bob id; every other `.bmd` and palette is a page. */
const DEFAULT_BMD = 'data/x/ls_houses_viking.bmd';
const VIKING4_BMD = 'data/x/ls_houses_viking4.bmd';
const VIKING4_HOUSE01 = 'ls_houses_viking4.house01';
const VIKING4_HOUSE02 = 'ls_houses_viking4.house02';

const body = (bobId: number, over: Partial<BuildingBobRow> = {}): BuildingBobRow => ({
  tribeId: VIKING,
  typeId: HOME,
  level: 0,
  bmd: VIKING4_BMD,
  paletteName: 'house01',
  bobId,
  editName: HOME_RECORD,
  ...over,
});

const layer = (bobId: number, over: Partial<ConstructionLayerRow> = {}): ConstructionLayerRow => ({
  tribeId: VIKING,
  typeId: HOME,
  level: 0,
  upgrade: false,
  stackIdx: 0,
  bmd: VIKING4_BMD,
  paletteName: 'house01',
  bobId,
  fromPct: 0,
  toPct: 100,
  editName: HOME_RECORD,
  ...over,
});

const source: LookSource = {
  typeId: HOME,
  record: { tribeId: VIKING, editName: HOME_RECORD },
  stageLevels: [0, 1],
  level: 0,
  nextType: NEXT_TIER,
};

const ir: ContentIr = {
  buildingBobs: [
    body(10),
    body(10, { paletteName: 'house02' }),
    body(11, { level: 1 }),
    // Another record of the same type and another tribe's: neither is this look's.
    body(90, { editName: 'viking hall' }),
    body(91, { tribeId: FRANK }),
  ],
  constructionLayers: [
    layer(3, { stackIdx: 1, fromPct: 20 }),
    layer(2, { stackIdx: 0, toPct: 50 }),
    layer(13, { upgrade: true }),
    // A higher level's stack: the from-scratch rise is the lowest level's.
    layer(7, { level: 1 }),
    layer(95, { editName: 'viking hall' }),
  ],
};

describe('the art of one look', () => {
  const rows = lookRows(ir, source);

  it("draws its own record's rows: a body per skin per stage, the lowest level's stack in stacking order", () => {
    const art = bindLookArt(rows, source, lookPages(rows));
    expect(art.stages).toEqual([
      {
        bodies: [
          { layer: VIKING4_HOUSE01, bob: 10 },
          { layer: VIKING4_HOUSE02, bob: 10 },
        ],
      },
      { bodies: [{ layer: VIKING4_HOUSE01, bob: 11 }] },
    ]);
    expect(art.construction).toEqual([
      [
        { layer: VIKING4_HOUSE01, bob: 2, fromPct: 0, toPct: 50 },
        { layer: VIKING4_HOUSE01, bob: 3, fromPct: 20, toPct: 100 },
      ],
    ]);
    expect(art.upgrade).toEqual({
      typeId: NEXT_TIER,
      skins: [[{ layer: VIKING4_HOUSE01, bob: 13, fromPct: 0, toPct: 100 }]],
    });
  });

  it("carries a stage's shadow bob and keeps a repeated line once, where it last stands", () => {
    const shadowed = lookRows(
      {
        constructionLayers: [
          layer(4, { stackIdx: 0, shadowBobId: 13, fromPct: 20 }),
          layer(2, { stackIdx: 1, toPct: 50 }),
          layer(4, { stackIdx: 2, shadowBobId: 13, fromPct: 20 }),
        ],
      },
      source,
    );
    expect(bindLookArt(shadowed, source, lookPages(shadowed)).construction).toEqual([
      [
        { layer: VIKING4_HOUSE01, bob: 2, fromPct: 0, toPct: 50 },
        { layer: VIKING4_HOUSE01, bob: 4, shadowBob: 13, fromPct: 20, toPct: 100 },
      ],
    ]);
  });

  it('leaves out a skin whose page did not load rather than drawing a stranger frame id', () => {
    const art = bindLookArt(rows, source, new Set([VIKING4_HOUSE01]));
    expect(art.stages[0]?.bodies).toEqual([{ layer: VIKING4_HOUSE01, bob: 10 }]);
    expect(bindLookArt(rows, source, new Set()).stages[0]?.bodies).toEqual([]);
  });

  it("draws a default-family row by bare bob id, whose page the building kind's layer holds", () => {
    const defaultSource: LookSource = { ...source, stageLevels: [0] };
    const defaultRows = lookRows({ buildingBobs: [body(12, { bmd: DEFAULT_BMD })] }, defaultSource);
    expect(lookPages(defaultRows)).toEqual(new Set());
    expect(bindLookArt(defaultRows, defaultSource, new Set()).stages[0]?.bodies).toEqual([12]);
  });

  it('carries the record tribe and the looks its upgrades rise into', () => {
    const upgrades = { [NEXT_TIER]: 7 };
    const art = bindLookArt(rows, { ...source, upgrades }, lookPages(rows));
    expect(art.tribe).toBe(VIKING);
    expect(art.upgrades).toEqual(upgrades);
  });
});
