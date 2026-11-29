import type { TerrainEntities } from '@open-northland/data';
import {
  decodeTerrain,
  MAX_LIST_ENTRIES,
  type MapContentNames,
  mapStageRefusals,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { type ConvertedMap, convertMapFolder, convertMapTree } from '../../src/convert.js';
import { liftScript } from '../../src/script/lift.js';
import { liftWarnings } from '../../src/script/report.js';
import { treeOf } from '../support/folder.js';
import { groundedMapDat, loweredScript, plaintextMap, TABLES, under } from '../support/maps.js';
import { testOpus } from '../support/opus.js';
import { LATTICE, liftIni, ruleOf, scriptOf } from '../support/script.js';

/** A converted original skips the content stage, so the stages read no name. */
const NO_NAMES: MapContentNames = {
  tribes: [],
  species: [],
  jobs: [],
  goods: [],
  vehicles: [],
  buildings: [],
  experienceTracks: [],
  palettes: [],
  houses: [],
  landscape: [],
  patterns: [],
  transitions: [],
  materials: [],
  equipment: { goods: [], holders: [] },
  bodies: [],
};
/** How much longer four times the script may take to lift: well under the sixteen of quadratic work,
 *  with room for a contended machine. */
const LINEAR_GROWTH_LIMIT = 9;
const CELLS = 10;
const LAND = 2;

/** The plaintext files of a 10 x 10 cell map with `sections` as its script and `objects` as its
 *  `[StaticObjects]` lines. */
function mapFilesOf(sections: string, objects = ''): Record<string, string | Uint8Array> {
  return {
    ...plaintextMap('Wyspa'),
    'map.dat': groundedMapDat(CELLS, CELLS, new Array(CELLS * CELLS * 4).fill(LAND)),
    'mission.inc': sections,
    'staticobjects.inc': `[StaticObjects]\n${objects}`,
  };
}

const OPTIONS = { tables: TABLES, opus: testOpus, provenance: 'user', rootName: 'Wyspa' } as const;

/** What the format's stages after the shape stage refuse the converted map for. */
function refusalsOf(map: ConvertedMap): string[] {
  const { meta, strings, briefing } = map.documents;
  const main = { terrain: decodeTerrain(map.terrainDocument), script: map.scriptDocument, strings, briefing };
  return mapStageRefusals({ meta, main, subMaps: new Map() }, null, NO_NAMES).flatMap(({ refusals }) =>
    refusals.map((refusal) => `${refusal.reason} ${refusal.path.join('.')}`),
  );
}

describe('liftScript in a conversion', () => {
  it('gives every converted map a script document the format reads, its references resolving', async () => {
    const warnings: string[] = [];
    const map = await convertMapFolder(
      treeOf(
        mapFilesOf(
          '[playermisc]\nnametribe 0 77\n[misc_humannames]\nsetname 5 88\n' +
            '[MissionData]\ndescription 99\ngoal "PlayerDied" 1\nresult "PlayCutscene" 3 0\n' +
            'result "InfoShowString" 0 0 66\nresult "SetLandspace" 4 6 "tree pine" 1\nresult "MissionWon" 0\n',
        ),
      ),
      '',
      { ...OPTIONS, onWarning: (message) => warnings.push(message) },
    );
    expect(map.scriptDocument.header).toEqual({ document: 'script', format: 1, map: 'wyspa' });
    expect(map.scriptDocument.folders[0]?.rules[0]).toMatchObject({
      goalText: 't99',
      actions: { length: 4 },
    });
    // The texts and the page the script names and the folder lacks get empty records.
    expect(map.documents.strings.texts).toMatchObject({ t66: {}, t77: {}, t88: {}, t99: {} });
    expect(map.documents.briefing.pages.map((page) => page.id)).toEqual(['pg3']);
    expect(refusalsOf(map)).toEqual([]);
    expect(warnings).toEqual([expect.stringContaining('script lines kept as raw lines: unknownOpcode 1')]);
    // The game still reads the script as before.
    expect(loweredScript(map).missions).toHaveLength(1);
  });

  it('lifts a map without a script to a document that holds its units', async () => {
    const map = await convertMapFolder(
      treeOf({
        'map.dat': groundedMapDat(CELLS, CELLS, new Array(CELLS * CELLS * 4).fill(LAND)),
        'staticobjects.inc': '[StaticObjects]\nsethuman 0 "viking" "collector" 4 4 0 0\n',
      }),
      '',
      OPTIONS,
    );
    expect(map.scriptDocument.units).toMatchObject([{ id: 'u1', kind: 'person', job: 'collector' }]);
    expect(map.scriptDocument.seats).toEqual([]);
    expect(refusalsOf(map)).toEqual([]);
  });

  it('skips a map whose script no document holds, and converts the rest of the archive', async () => {
    const endless = '[MissionData]\ngoal "TimeGone" 1\n'.repeat(70_000);
    const { maps, skipped } = await convertMapTree(
      treeOf({
        ...under('Dobra', mapFilesOf(ruleOf('goal "TimeGone" 1'))),
        ...under('Zla', mapFilesOf(endless)),
      }),
      OPTIONS,
    );
    expect(maps.map((map) => map.id)).toEqual(['dobra']);
    expect(skipped).toEqual([
      { folder: 'Zla', message: expect.stringContaining('script: the map makes no valid script document') },
    ]);
  });
});

describe('liftScript on hostile scripts', () => {
  /** The stages' refusals of a lifted script over an otherwise plain map. */
  async function hostile(
    sections: string,
    objects?: string,
  ): Promise<{ map: ConvertedMap; refusals: string[] }> {
    const map = await convertMapFolder(treeOf(mapFilesOf(sections, objects)), '', OPTIONS);
    return { map, refusals: refusalsOf(map) };
  }

  it('reads a rule with more lines than a rule holds as no valid document', () => {
    const full = new Array(MAX_LIST_ENTRIES).fill('goal "TimeGone" 1');
    expect(liftIni(ruleOf(...full)).document.folders[0]?.rules[0]?.conditions).toHaveLength(MAX_LIST_ENTRIES);
    expect(() => liftIni(ruleOf(...full, 'goal "TimeGone" 1'))).toThrow(
      /the conditions of rule 0 holds 4097 entries, more than 4096/,
    );
    // A full rule that never holds has no room for the time that says so.
    expect(() => liftIni(ruleOf('successfullif 9', ...full))).toThrow(/rule 0 never holds and is full/);
  });

  it('converts a map whose placement holds an integer no number holds exactly, without that unit', async () => {
    const map = await convertMapFolder(
      treeOf({
        'map.dat': groundedMapDat(CELLS, CELLS, new Array(CELLS * CELLS * 4).fill(LAND)),
        'staticobjects.inc':
          '[StaticObjects]\nsethuman 0 "viking" "collector" 99999999999999999999 4 0 0\n' +
          'sethuman 0 "viking" "collector" 4 4 0 0\n',
      }),
      '',
      OPTIONS,
    );
    expect(map.scriptDocument.units.map((unit) => [unit.hx, unit.hy])).toEqual([[4, 4]]);
  });

  it('keeps every line of unknown opcodes, absurd numbers and names that join nothing as raw lines', async () => {
    const { map, refusals } = await hostile(
      ruleOf(
        'goal "NoSuchGoal" 1 2 3',
        'goal ""',
        'goal "TimeGone" 4294967296',
        'goal "FindPosByHumans" 2147483648 1 1 1',
        'goal "FindPosByHumans" 1 99999999999 1 1',
        'goal "BuildHumans" 0 "x; DROP" 1 0',
        'result "SetHumanBehaviourFlag" 1 -1',
        'result "SetGuiMarker" 10 4 4',
        'result "InfoShowString" 0 5 1',
        'result "PlayCutscene" 1234567890 0',
        'result "ShowMessage" -4',
      ),
    );
    const [rule] = map.scriptDocument.folders[0]?.rules ?? [];
    const lines = [...(rule?.conditions ?? []), ...(rule?.actions ?? [])];
    expect(lines.map((line) => line.op)).toEqual(new Array(lines.length).fill('raw'));
    expect(map.scriptDocument.places).toEqual([]);
    expect(map.scriptDocument.groups).toEqual([]);
    expect(refusals).toEqual([]);
  });

  it('lifts rules that name themselves and each other, and conditions that name their own slot', async () => {
    const { map, refusals } = await hostile(
      `${ruleOf('goal "CheckMission" 0', 'goal "CheckMission" 1', 'result "ActivateMission" 1')}` +
        `${ruleOf('goal "IfMissionIsActive" 0', 'result "ActivateMission" 0', 'result "ActivateMission" 1')}` +
        '[AIData]\nAI_SetCondition_OnConditions 1 0 0 1 0 1\nAI_SetCondition_OnConditions 1 1 0 1 1 0\n' +
        'AI_SetCondition_OnConditionChangeDelayed 1 2 0 2 1 5\n',
    );
    const rules = map.scriptDocument.folders[0]?.rules ?? [];
    expect(rules.map((rule) => [rule.repeat === true, rule.conditions, rule.actions])).toEqual([
      [
        false,
        [
          { op: 'CheckMission', rule: 'r0' },
          { op: 'CheckMission', rule: 'r1' },
        ],
        [{ op: 'ActivateMission', rule: 'r1' }],
      ],
      [true, [{ op: 'IfMissionIsActive', rule: 'r0' }], [{ op: 'ActivateMission', rule: 'r0' }]],
    ]);
    expect(map.scriptDocument.computer[0]?.conditions).toHaveLength(3);
    expect(refusals).toEqual([]);
  });

  it('holds repeated seats, slots, numbers and goods each once, so nothing is named twice', async () => {
    const { map, refusals } = await hostile(
      '[playerdata]\nplayer 0 1 1 0\nplayer 0 2 2 1\nplayer 77 1 1 0\nplayer 1 1 99 0\n' +
        '[multiplayer]\nplayeroption 0 1 1 2\nplayeroption 0 2\nplayerhideinmenu 0 0 99\n' +
        '[AIData]\nAI_Disable 0\nAI_Disable 0\nAI_SetCondition_True 0 3\nAI_SetCondition_True 0 3\n' +
        `${ruleOf('goal "PayTribute" 3', 'goal "PayTribute" 3', 'goal "HousesDied" 6', 'goal "AnimalsDied" 6')}`,
      'sethouse 0 "viking home" 0 1 4 4 6\naddgoods "wood" 1\naddgoods "WOOD" 2\n' +
        'setanimal 20 "cattle" "adult" 6 6 7 0\n',
    );
    const { scriptDocument: script } = map;
    // The roster of the map's own `player.inc` holds seats 0 and 1 first.
    expect(script.seats.map((row) => row.seat)).toEqual([0, 1]);
    expect(script.lobby).toMatchObject({
      offers: [{ seat: 0, allowed: ['human', 'computer'] }],
      hidden: [0],
    });
    expect(script.computer.map((row) => [row.seat, row.conditions.length])).toEqual([[0, 1]]);
    expect(script.tributes).toEqual([{ id: 'tr3', slot: 3 }]);
    expect(script.units.map((unit) => [unit.kind, 'group' in unit ? unit.group : undefined])).toEqual([
      ['building', 'g1'],
      ['animal', 'g2'],
    ]);
    expect(script.units[0]).toMatchObject({ stock: [{ good: 'wood', count: 3 }] });
    expect(script.groups.map(({ kind, number }) => [kind, number])).toEqual([
      ['buildings', 6],
      ['animals', 7],
    ]);
    expect(refusals).toEqual([]);
  });

  it('refuses a map whose placed unit holds a number no unit stores', () => {
    const { script } = scriptOf('[playerdata]\nplayer 0 1 1 0\n');
    const absurd: TerrainEntities = {
      buildings: [],
      humans: [{ tribe: 'viking', role: 'collector', player: 0, hx: 2, hy: 2, behaviourFlags: 2 ** 40 }],
      animals: [],
      vehicles: [],
      guides: [],
      familyLinks: [],
    };
    expect(() =>
      liftScript({ id: 'wyspa', script, entities: absurd, lattice: LATTICE }, TABLES.script),
    ).toThrow(/^script: the map makes no valid script document: placed person 1/);
  });

  it('keeps the lines nothing reads up to the cap of a list and cuts a line to the cap of its tokens', () => {
    const tokens = new Array(MAX_LIST_ENTRIES + 5).fill('7').join(' ');
    const stray = new Array(MAX_LIST_ENTRIES + 3)
      .fill('[misc_startpositions]\nstartposition 0 1 1')
      .join('\n');
    const lifted = liftIni(
      `[playerdata]\nplayer 0 1 1 0\ndiplomacy 0 0 1\n${stray}\n${ruleOf(`goal "NoSuchGoal" ${tokens}`)}`,
    );
    // The row the game reads stays; the lines nothing reads fill the rest of the list.
    expect(lifted.document.unparsed).toHaveLength(MAX_LIST_ENTRIES);
    expect(lifted.document.unparsed[0]).toEqual({
      section: 'playerdata',
      key: 'diplomacy',
      values: ['0', '0', '1'],
    });
    const [raw] = lifted.document.folders[0]?.rules[0]?.conditions ?? [];
    expect(raw?.op === 'raw' && raw.tokens.length).toBe(MAX_LIST_ENTRIES);
    expect(lifted.report.dropped).toEqual({ unreadLinePastCap: 4, unreadTokensCut: 1 });
    expect(liftWarnings(lifted.report)).toEqual([
      'script lines kept as raw lines: unknownOpcode 1',
      'script rows left out: unreadTokensCut 1, unreadLinePastCap 4',
    ]);
  });

  it('refuses a list the game reads past its cap as soon as it passes it', () => {
    const palettes = new Array(MAX_LIST_ENTRIES + 1).fill('setpalette 5 "skin_a"').join('\n');
    expect(() => liftIni(`[misc_humangraphics]\n${palettes}\n`)).toThrow(
      /the palettes of group number 5 holds 4097 entries, more than 4096/,
    );
  });

  it('lifts a very large script in time that grows with its size, not with its square', () => {
    /** The milliseconds a script of `rows` palette rows, trades, name lines and rules takes. */
    const elapsed = (rows: number): number => {
      const each = (make: (n: number) => string) =>
        Array.from({ length: rows }, (_, n) => make(n)).join('\n');
      const ini =
        `[misc_humangraphics]\n${each((n) => `setpalette ${1 + (n % 4000)} "skin_a"`)}\n` +
        `[misc_tradeagreement]\n${each((n) => `tradeagreement ${1 + (n % 4000)} 1 4 2 1`)}\n` +
        `[misc_humannames]\n${each((n) => `setname ${n + 1} ${n}`)}\n` +
        `[AIData]\n${each((n) => `HAI_DisableHouseBuild ${n % 16} ${n}`)}\nAI_Disable 3\n` +
        each((n) => ruleOf(`goal "FindPosByHumans" ${n + 1} ${n} 4 2`));
      const { script } = scriptOf(ini);
      const start = performance.now();
      liftScript({ id: 'wyspa', script, lattice: LATTICE }, TABLES.script);
      return performance.now() - start;
    };
    elapsed(2_000);
    const small = elapsed(8_000);
    const large = elapsed(32_000);
    // Four times the rows: linear work takes about four times as long, quadratic work sixteen.
    expect(large / small).toBeLessThan(LINEAR_GROWTH_LIMIT);
  });
});

describe('liftWarnings', () => {
  it('names each loss with its count and stays silent on rows that lose nothing', () => {
    const { report } = liftIni(
      '[playerdata]\nplayer 0 1 1 0\ndiplomacy 0 0 1\n[misc_startpositions]\nstartposition 0 1 1\n' +
        '[allowedthings]\nforbidjob 0 1 36\n[StaticObjects]\nsethuman 0 "viking" "no such job" 1 1 0 0\n' +
        `${ruleOf('goal "NoSuchGoal"', 'goal "PlayerDied" 99')}`,
    );
    expect(liftWarnings(report)).toEqual([
      'script lines kept as raw lines: unknownOpcode 1, playerNotASeat 1',
      'script rows kept unparsed: nameWithoutRecord 1',
      'script rows left out: unitNameUnresolved 1',
    ]);
    expect(liftWarnings(liftIni('[misc_startpositions]\nstartposition 0 1 1\n').report)).toEqual([]);
  });
});
