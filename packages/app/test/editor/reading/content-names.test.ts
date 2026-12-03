import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import type { UiString } from '../../../src/content/gui/gfx.js';
import { contentNames } from '../../../src/editor/reading/content-names.js';

const WOLVES = 9;
const SOLDIER = 31;
const SMITHY = 31;
const SMITHY_2 = 32;

/** The test content with a smithy chain of two levels, as `[GfxHouse]` records bind it, and sound
 *  groups, three of them binding one id. */
function content(): ContentSet {
  const base = testContent();
  const [building] = base.buildings;
  if (building === undefined) throw new Error('the test content has no building');
  const level = (typeId: number, at: number) => ({
    tribeId: 1,
    typeId,
    level: at,
    bmd: 'smithy.bmd',
    paletteName: 'house01',
    bobId: at,
    editName: 'viking smithy',
  });
  return {
    ...base,
    buildings: [
      ...base.buildings,
      { ...building, typeId: SMITHY, id: 'work_smithy_00' },
      { ...building, typeId: SMITHY_2, id: 'work_smithy_01' },
    ],
    buildingBobs: [level(SMITHY, 0), level(SMITHY_2, 1)],
    sounds: {
      ...base.sounds,
      staticGroups: [
        { name: 'Magic Horn', logicSoundTypes: [56], sfx: [] },
        { name: 'Generic Viking Female', logicSoundTypes: [44], sfx: [] },
        { name: 'Generic Latin Female', logicSoundTypes: [44], sfx: [] },
        { name: ' ', logicSoundTypes: [44], sfx: [] },
      ],
    },
  };
}

/** The game's string tables: the wolves and the unarmed soldier. */
const strings: UiString = (table, id, fallback) =>
  table === 'tribes' && id === WOLVES ? 'Wilk' : table === 'jobs' && id === SOLDIER ? 'Żołnierz' : fallback;

describe("the content's names in a rule's sentence", () => {
  const names = contentNames(content(), strings, (graphic) => (graphic === 'beech 01' ? 'Buk 1' : undefined));

  it("names a tribe by the game's catalogue and a species by its string table", () => {
    expect(names.content('tribe', 'viking')).toBe('Wiking');
    expect(names.content('tribe', 'test_wolves')).toBe('Wilk');
    expect(names.content('job', 'soldier_unarmed')).toBe('Żołnierz');
  });

  it('names a building record with the level the line asks for, its lowest without one', () => {
    expect(names.building('viking smithy', 1)).toBe('Kuźnia (poziom 2)');
    expect(names.building('viking smithy', null)).toBe('Kuźnia (poziom 1)');
  });

  it('keeps a name the content lacks, and the data names no catalogue translates, as stored', () => {
    expect(names.content('good', 'no_such_good')).toBe('no_such_good');
    expect(names.building('egypt smithy', 0)).toBe('egypt smithy');
    expect(names.content('landscape', 'tree 01')).toBe('tree 01');
    // A landscape graphic reads as the Obiekty catalogue labels it.
    expect(names.content('landscape', 'beech 01')).toBe('Buk 1');
    expect(names.sound('openWoodenChest')).toBe('Magic Horn');
    expect(names.sound('openMagicalChest')).toBeUndefined();
  });

  it('names a sound by the group the game plays for it: the last named group that binds it', () => {
    expect(names.sound('genericFemale')).toBe('Generic Latin Female');
  });
});
