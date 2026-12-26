import type { GfxPattern, HumanVoices, SoundBank, TerrainPattern } from '@open-northland/data';
import type { EntitySnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { groupFiles, SILENT_PLACEHOLDER_FILE } from '../../../src/data/bank/bank.js';
import { humanVoicesOf, responseGroup } from '../../../src/data/bank/voices.js';
import { buildSoundIndex } from '../../../src/index.js';

/**
 * The sound index build: the raw bank's lookups plus the ground→ambient joins that bridge a ground
 * pattern's `editGroups` (or a cell `typeId`'s representative pattern) to the pattern-GROUP-keyed beds.
 */

/** A second id the hammer group answers to, as `Stone Ore` lists three. */
const STONE_SOUND = 3;

const bank: SoundBank = {
  staticGroups: [
    {
      name: 'Hammer Wood',
      logicSoundTypes: [1, STONE_SOUND],
      sfx: [{ file: 'static/hammer01.wav', params: [80] }],
    },
    { name: '', logicSoundTypes: [], sfx: [{ file: 'static/skip.wav', params: [] }] }, // nameless → skipped
    // A duplicated logicSoundTypes: [the] first-listed group keeps the id (the bank's one known collision).
    {
      name: 'SocialTalk Male',
      logicSoundTypes: [61],
      sfx: [{ file: 'voice/male_social.wav', params: [80] }],
    },
    { name: 'SocialTalk Dup', logicSoundTypes: [61], sfx: [{ file: 'voice/dup.wav', params: [80] }] },
    { name: 'Stag Sounds', logicSoundTypes: [], sfx: [{ file: SILENT_PLACEHOLDER_FILE, params: [80] }] },
    {
      name: 'Yawn Man',
      logicSoundTypes: [35],
      sfx: [
        { file: SILENT_PLACEHOLDER_FILE, params: [80] },
        { file: 'generic/human_yawn m 01.wav', params: [80] },
      ],
    },
    { name: 'Sleep Woman', logicSoundTypes: [36], sfx: [{ file: SILENT_PLACEHOLDER_FILE, params: [80] }] },
  ],
  ambient: [
    {
      name: 'Meadow Green',
      patternGroups: ['meadow green'],
      landscapeGroups: [],
      sfx: [{ file: 'ambient/meadow1.wav', params: [0, 0, 0] }],
    },
    {
      name: 'Water See',
      patternGroups: ['water 2x2'],
      landscapeGroups: [],
      sfx: [{ file: 'ambient/water3.wav', params: [0, 0, 0] }],
    },
    {
      name: 'Forest',
      patternGroups: ['meadow megadark'],
      landscapeGroups: [],
      sfx: [{ file: 'ambient/forest2.wav', params: [0, 0, 0] }],
    },
  ],
  jingles: [{ name: '', musicType: 26, sfx: [{ file: 'jingles/jingles_housebuilt.wav', params: [] }] }],
  humanVoices: [
    { tribe: 1, voiceClass: 'male', scream: 'Man Get Hit', respondOk: ['Viking male ok 01'], respondNo: [] },
    { tribe: 1, voiceClass: 'female', generic: 'Generic Viking Female', respondOk: [], respondNo: [] },
    { tribe: 5, voiceClass: 'male', scream: 'Weresnake Get Hit', respondOk: [], respondNo: [] },
  ],
  attackAlerts: [],
  animalCalls: [{ tribe: 8, minCount: 1, probability: 10, group: 'Bear Sounds' }],
};

/** The shipped data's shape: almost every land typeId names "meadow 01" as its representative, while a
 *  decoded map's ground carries the forest and water patterns themselves, in mixed-case `EditName`s. */
const gfxPatterns = [
  { id: 5, editName: 'meadow 01', editGroups: ['meadow all', 'meadow green'] },
  { id: 9, editName: 'block water 00 00 00', editGroups: ['water 2x2', 'water all'] },
  { id: 11, editName: 'Meadow MegaDark 00 00 00', editGroups: ['meadow all', 'meadow MegaDark'] },
  { id: 12, editName: 'water 01', editGroups: ['water all'] },
  { id: 13, editName: 'border', editGroups: ['misc'] },
] as unknown as GfxPattern[];

const terrainPatterns = [
  { typeId: 1, patternId: 5 },
  { typeId: 2, patternId: 5 },
  { typeId: 4, patternId: 5 }, // a forest typeId, still on the meadow representative
  { typeId: 7, patternId: 9 },
  { typeId: 99, patternId: 404 }, // representative pattern absent → no ambient
] as unknown as TerrainPattern[];

describe('buildSoundIndex', () => {
  const index = buildSoundIndex(bank, gfxPatterns, terrainPatterns);

  it('indexes groups by every logicSoundType they list, a later group winning a repeated id', () => {
    expect(index.groupsByLogicSoundType.get(1)).toEqual(['static/hammer01.wav']);
    expect(index.groupsByLogicSoundType.get(STONE_SOUND)).toEqual(['static/hammer01.wav']);
    expect(index.groupsByLogicSoundType.get(61)).toEqual(['voice/dup.wav']);
  });

  it("drops the data's silent placeholder slots, so a group of only placeholders plays nothing", () => {
    expect(groupFiles(index, 'Stag Sounds')).toBeUndefined();
    expect(index.groupsByLogicSoundType.get(36)).toEqual([]);
    expect(index.groupsByLogicSoundType.get(35)).toEqual(['generic/human_yawn m 01.wav']);
  });

  it('keys the creature voice tables by tribe and class', () => {
    expect(index.humanVoices.get(1)?.get('male')?.scream).toBe('Man Get Hit');
    expect(index.humanVoices.get(1)?.get('female')?.generic).toBe('Generic Viking Female');
    expect(index.humanVoices.get(1)?.get('child')).toBeUndefined(); // a class the tribe leaves silent
    expect(index.humanVoices.get(5)?.get('male')?.scream).toBe('Weresnake Get Hit');
    expect(index.animalCalls.get(8)?.group).toBe('Bear Sounds');
    expect(index.animalCalls.get(9)).toBeUndefined();
  });
});

describe('tribe voice borrowing', () => {
  const SARACEN = 4;
  const EGYPT = 7;
  const tribes = [
    { typeId: SARACEN, id: 'saracen' },
    { typeId: EGYPT, id: 'egypt' },
  ];
  const saracenRows: HumanVoices[] = [
    {
      tribe: SARACEN,
      voiceClass: 'male',
      scream: 'Man Get Hit',
      generic: 'Generic Arabian Male',
      respondOk: ['Arabian male ok 01', 'Arabian male ok 02'],
      respondNo: ['Arabian male no 01'],
    },
    {
      tribe: SARACEN,
      voiceClass: 'female',
      scream: 'Woman Get Hit',
      generic: 'Generic Viking Female',
      respondOk: [],
      respondNo: [],
    },
    { tribe: SARACEN, voiceClass: 'child', generic: 'Generic Viking Children', respondOk: [], respondNo: [] },
  ];
  const voiced = (rows: readonly HumanVoices[]): SoundBank => ({ ...bank, humanVoices: [...rows] });
  const egyptian = (id: number, components: Record<string, unknown> = {}): EntitySnapshot => ({
    id,
    components: { Settler: { tribe: EGYPT, jobType: null }, Person: { person: true }, ...components },
  });

  it('gives a voiceless Egyptian settler an answer pool and a scream pool', () => {
    const index = buildSoundIndex(voiced(saracenRows), [], [], tribes);
    const man = egyptian(3);
    expect(responseGroup(index, man)).toBe('Arabian male ok 02');
    expect(humanVoicesOf(index, man)?.scream).toBe('Man Get Hit');
  });

  it('never borrows for a tribe with rows of its own', () => {
    const own: HumanVoices = {
      tribe: EGYPT,
      voiceClass: 'male',
      scream: 'Pharaoh Get Hit',
      respondOk: ['Egypt male ok 01'],
      respondNo: [],
    };
    const index = buildSoundIndex(voiced([...saracenRows, own]), [], [], tribes);
    expect(responseGroup(index, egyptian(3))).toBe('Egypt male ok 01');
    expect(humanVoicesOf(index, egyptian(3, { Female: { female: true } }))).toBeUndefined();
  });
});
