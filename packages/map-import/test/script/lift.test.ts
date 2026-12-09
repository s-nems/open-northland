import { buildingLooks, peopleTable } from '@open-northland/data';
import type { MapStaticObjects } from '@open-northland/formats/ini';
import {
  decodeTerrain,
  LISTING_TYPE_CODES,
  lowerScript,
  MAP_FORMAT_VERSION,
  MAX_LIST_ENTRIES,
  MAX_RULE_LINES,
  MAX_SCRIPT_RULES,
  type MapContentNames,
  mapStageRefusals,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type ConvertedMap, convertMapFolder, convertMapTree } from '../../src/convert.js';
import { liftScript } from '../../src/script/lift.js';
import { liftWarnings, RESOLVED_LINE_TOKENS } from '../../src/script/report.js';
import { treeOf } from '../support/folder.js';
import { groundedMapDat, loweredScript, plaintextMap, TABLES, under } from '../support/maps.js';
import { testOpus } from '../support/opus.js';
import { LATTICE, liftIni, ruleOf, scriptOf } from '../support/script.js';

/** A converted original skips the content stage, so the stages read no name. */
const NO_NAMES: MapContentNames = {
  tribes: [],
  species: [],
  monsters: [],
  jobs: [],
  people: peopleTable({}),
  goods: [],
  vehicles: [],
  buildings: [],
  experienceTracks: [],
  palettes: [],
  buildingSets: [],
  buildingLooks: [],
  landscape: [],
  chests: [],
  patterns: [],
  transitions: [],
  materials: [],
  equipment: { goods: [], holders: [] },
  bodies: [],
  aliases: {},
};
/** How much longer four times the script may take to lift: well under the sixteen of quadratic work,
 *  with room for a contended machine. */
const LINEAR_GROWTH_LIMIT = 9;
const CELLS = 10;
const LAND = 2;
/** The tailor's workshop's upper level in the test content. */
const TAILOR_TOP = 19;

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

/** A `misc.inc` listing the map for multiplayer, where a lobby table is read. */
const MULTIPLAYER_LISTING = `[misc_maptype]\nmaptype ${LISTING_TYPE_CODES.multiplayer}\n`;

const OPTIONS = { tables: TABLES, opus: testOpus, provenance: 'user', rootName: 'Wyspa' } as const;

/** What the format's stages after the shape stage refuse the converted map for. */
function refusalsOf(map: ConvertedMap): string[] {
  const { meta, texts, briefing } = map.documents;
  const main = { terrain: decodeTerrain(map.terrainDocument), script: map.scriptDocument, texts, briefing };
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
    expect(map.scriptDocument.header).toEqual({
      document: 'script',
      format: MAP_FORMAT_VERSION,
      map: 'wyspa',
    });
    expect(map.scriptDocument.folders[0]?.rules[0]).toMatchObject({
      objective: 't99',
      // The game does nothing for the result it does not know, so the document leaves it out.
      actions: { length: 3 },
    });
    // The texts and the page the script names and the folder lacks get empty records.
    expect(map.documents.texts.texts).toMatchObject({ t66: {}, t77: {}, t88: {}, t99: {} });
    expect(map.documents.briefing.pages.map((page) => page.id)).toEqual(['pg3']);
    expect(refusalsOf(map)).toEqual([]);
    expect(warnings).toEqual([
      expect.stringContaining('script lines no typed line holds: unknownOpcode 1'),
      expect.stringContaining(
        'rule 0, actions: ["SetLandspace","4","6","tree pine","1"] (unknownOpcode) left out',
      ),
    ]);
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
    // No roster says whose people the seat plays, so the person names his own.
    expect(map.scriptDocument.units).toMatchObject([
      { id: 'u1', kind: 'person', tribe: 'viking', profession: 'collector' },
    ]);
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

describe('liftScript names', () => {
  it('writes a palette slug the pack renamed as the pack spells it now', () => {
    const { script } = scriptOf(
      '[misc_humannames]\nsetname 30 100\n[misc_humangraphics]\nsetpalette 30 "nword"\n',
    );
    const { document } = liftScript({ id: 'wyspa', script, lattice: LATTICE }, TABLES.script);
    expect(document.groups[0]).toMatchObject({ palettes: ['dark skin'] });
  });

  it("converts an original's tailor's workshop, spelt sewery, to the pack's tailor", async () => {
    const map = await convertMapFolder(
      treeOf(
        mapFilesOf(
          '[playerdata]\nplayer 0 1 1 0\n' +
            ruleOf('goal "BuildHouses" 0 "work sewery 01" 1 0', 'goal "BuildHouses" 0 "Viking Sewery" 1 0'),
          'sethouse 0 "viking sewery" 1 1 4 4 0\n',
        ),
      ),
      '',
      OPTIONS,
    );
    const { scriptDocument: script } = map;
    expect(script.folders[0]?.rules[0]?.conditions).toMatchObject([
      { kind: 'buildingCount', houseType: 'work_tailor_01' },
      { kind: 'buildingCount', houseType: 'work_tailor_00' },
    ]);
    expect(script.units).toMatchObject([{ kind: 'building', houseType: 'work_tailor_01', set: 'viking' }]);
    expect(JSON.stringify(script)).not.toMatch(/sewery/i);
    const [placed] = lowerScript(script, TABLES.lowering).entities.buildings;
    expect(placed && buildingLooks(TABLES.lowering).resolve(placed)).toMatchObject({
      typeId: TAILOR_TOP,
      editName: 'viking tailor',
      level: 1,
    });
  });
});

describe('liftScript on hostile scripts', () => {
  /** The stages' refusals of a lifted script over an otherwise plain map. */
  async function hostile(
    sections: string,
    objects?: string,
    listing = '',
  ): Promise<{ map: ConvertedMap; refusals: string[] }> {
    const files = { ...mapFilesOf(sections, objects), ...(listing === '' ? {} : { 'misc.inc': listing }) };
    const map = await convertMapFolder(treeOf(files), '', OPTIONS);
    return { map, refusals: refusalsOf(map) };
  }

  it('leaves out the lobby table of a map no multiplayer list shows, with a warning', async () => {
    const warnings: string[] = [];
    const lobby = '[playerdata]\nplayer 0 1 1 0\n[multiplayer]\nplayeroption 0 1 1\n';
    const files = treeOf(mapFilesOf(lobby));
    const map = await convertMapFolder(files, '', {
      ...OPTIONS,
      onWarning: (message) => warnings.push(message),
    });
    expect(map.scriptDocument.lobby).toBeUndefined();
    expect(warnings).toEqual([
      expect.stringContaining('the lobby table of a map no multiplayer list shows is left out'),
    ]);
    expect((await hostile(lobby, undefined, MULTIPLAYER_LISTING)).map.scriptDocument.lobby).toBeDefined();
  });

  it('reads a rule with more lines than a rule holds as no valid document', () => {
    const full = new Array(MAX_RULE_LINES).fill('goal "TimeGone" 1');
    expect(liftIni(ruleOf(...full)).document.folders[0]?.rules[0]?.conditions).toHaveLength(MAX_RULE_LINES);
    expect(() => liftIni(ruleOf(...full, 'goal "TimeGone" 1'))).toThrow(
      new RegExp(`conditions holds ${MAX_RULE_LINES + 1} entries, more than ${MAX_RULE_LINES}`),
    );
    // A rule that never holds takes one condition more to say so.
    expect(() => liftIni(ruleOf('successfullif 9', ...full))).toThrow(
      new RegExp(`holds ${MAX_RULE_LINES + 1} entries`),
    );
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

  it('resolves every line of unknown opcodes, absurd numbers and names that join nothing', async () => {
    const { map, refusals } = await hostile(
      ruleOf(
        'goal "NoSuchGoal" 1 2 3',
        'goal ""',
        'goal "TimeGone" 4294967296',
        'goal "FindPosByHumans" 2147483648 1 1 1',
        'goal "FindPosByHumans" 1 99999999999 1 1',
        'goal "BuildHumans" 0 "x; DROP" 1 0',
        'result "SetHumanBehaviourFlag" 1 99999999999',
        'result "SetGuiMarker" 10 4 4',
        'result "InfoShowString" 0 12 1',
        'result "PlayCutscene" 1234567890 0',
        'result "ShowMessage" -4',
      ),
    );
    const [rule] = map.scriptDocument.folders[0]?.rules ?? [];
    expect(rule?.conditions.map((line) => line.kind)).toEqual([
      'always',
      'always',
      'never',
      'never',
      'never',
      'never',
    ]);
    expect(rule?.actions).toEqual([]);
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
          { kind: 'ruleHolds', rule: 'r0' },
          { kind: 'ruleHolds', rule: 'r1' },
        ],
        [{ kind: 'switchOnRule', rule: 'r1' }],
      ],
      [true, [{ kind: 'ruleActive', rule: 'r0' }], [{ kind: 'switchOnRule', rule: 'r0' }]],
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
      MULTIPLAYER_LISTING,
    );
    const { scriptDocument: script } = map;
    // The roster of the map's own `player.inc` holds seats 0 and 1 first.
    expect(script.seats.map((row) => row.seat)).toEqual([0, 1]);
    expect(script.lobby).toMatchObject({
      offers: [{ seat: 0, allowed: ['human', 'computer'] }],
      hidden: [0],
    });
    expect(script.computer.map((row) => [row.seat, row.conditions.length])).toEqual([[0, 1]]);
    expect(script.tributes).toEqual([{ id: 'tr3' }]);
    expect(script.units.map((unit) => [unit.kind, 'group' in unit ? unit.group : undefined])).toEqual([
      ['building', 'gb6'],
      ['animal', 'ga7'],
    ]);
    expect(script.units[0]).toMatchObject({ stock: [{ good: 'wood', amount: 3 }] });
    expect(script.groups.map(({ id, kind }) => [id, kind])).toEqual([
      ['gb6', 'buildings'],
      ['ga7', 'animals'],
      ['ga6', 'animals'],
    ]);
    expect(refusals).toEqual([]);
  });

  it('refuses a map whose placed unit holds a number no unit stores', () => {
    const { script } = scriptOf('[playerdata]\nplayer 0 1 1 0\n');
    const absurd: MapStaticObjects = {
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

  it('leaves out the lines nothing reads, however many, and names a long line by its first tokens', () => {
    const tokens = new Array(MAX_LIST_ENTRIES + 5).fill('7').join(' ');
    const strays = MAX_LIST_ENTRIES + 3;
    const stray = new Array(strays).fill('[misc_startpositions]\nstartposition 0 1 1').join('\n');
    const lifted = liftIni(
      `[playerdata]\nplayer 0 1 1 0\n${stray}\n${ruleOf(`goal "NoSuchGoal" ${tokens}`)}`,
    );
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([{ kind: 'always' }]);
    expect(lifted.report.resolvedLines.map((line) => line.tokens.length)).toEqual([RESOLVED_LINE_TOKENS]);
    expect(lifted.report.dropped).toEqual({ undecodedLine: strays });
    // A line nothing reads warns of nothing.
    expect(liftWarnings(lifted.report)).toEqual([
      'script lines no typed line holds: unknownOpcode 1',
      expect.stringContaining('rule 0, conditions: ["NoSuchGoal","7",'),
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
    // The largest stays within the rules a script may hold.
    elapsed(MAX_SCRIPT_RULES / 16);
    const small = elapsed(MAX_SCRIPT_RULES / 4);
    const large = elapsed(MAX_SCRIPT_RULES);
    // Four times the rows: linear work takes about four times as long, quadratic work sixteen.
    expect(large / small).toBeLessThan(LINEAR_GROWTH_LIMIT);
  });
});

describe("liftScript of the original's players past 15", () => {
  it('keeps them as seats with every row naming them, and holds their FindPos at once', () => {
    const { document, report } = liftIni(
      '[playerdata]\n' +
        'player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
        'player 19 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\n' +
        'diplomacy 0 19 #DIPLOMACY_STATE_ENEMY\n' +
        '[playermisc]\nplayerneverdies 19\n' +
        '[StaticObjects]\nsethuman 19 "frank" "collector" 6 6 0 0\n' +
        '[AIData]\nAI_UnitLimit 19 80\n' +
        ruleOf('goal "Population" 19 1', 'goal "FindPos" 19 4 4', 'result "ChangeHumanPlayerId" 100 19'),
    );
    expect(document.seats.map(({ seat, neverDies }) => ({ seat, neverDies }))).toEqual([
      { seat: 0, neverDies: undefined },
      { seat: 19, neverDies: true },
    ]);
    expect(document.relations).toEqual([{ from: 0, to: 19, stance: 'enemy' }]);
    expect(document.units.map((unit) => unit.seat)).toEqual([19]);
    expect(document.computer.map((seat) => seat.seat)).toEqual([19]);
    const [rule] = document.folders.flatMap((folder) => folder.rules);
    // The game keeps no explored map of a player past 15: a point counts as explored at once.
    expect(rule?.conditions).toEqual([{ kind: 'inhabitantCount', seat: 19, count: 1 }, { kind: 'always' }]);
    expect(rule?.actions).toEqual([{ kind: 'transferGroup', group: 'gp100', to: 19 }]);
    expect(report.changed).toEqual({ exploredAtOnce: 1 });
    expect(report.lost).toEqual({});
  });
});

describe('liftWarnings', () => {
  it('names each loss with its count and stays silent on rows that lose nothing', () => {
    const { report } = liftIni(
      '[playerdata]\nplayer 0 1 1 0\ndiplomacy 0 0 1\n[misc_startpositions]\nstartposition 0 1 1\n' +
        '[allowedthings]\nforbidjob 0 1 36\nallowjob 0 1 8\n[StaticObjects]\nsethuman 0 "viking" "no such job" 1 1 0 0\n' +
        `${ruleOf('goal "NoSuchGoal"', 'goal "PlayerDied" 99')}`,
    );
    expect(liftWarnings(report)).toEqual([
      'script lines no typed line holds: unknownOpcode 1, playerNotASeat 1',
      'rule 0, conditions: ["NoSuchGoal"] (unknownOpcode) stored as always',
      'rule 0, conditions: ["PlayerDied","99"] (playerNotASeat) stored as never',
      'script rows the format cannot hold, left out: allowRow 1',
      'script rows left out: unitNameUnresolved 1, banOfNothing 1',
    ]);
    expect(liftWarnings(liftIni('[misc_startpositions]\nstartposition 0 1 1\n').report)).toEqual([]);
  });
});
