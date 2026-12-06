import { describe, expect, it } from 'vitest';
import type { CifLine } from '../../src/cif.js';
import { cifLinesToSections, extractMapScript, parseIniSections } from '../../src/ini.js';

const SRC = { file: 'some_map/player.inc+mission.inc' } as const;

describe('extractMapScript', () => {
  // Mirrors the real plaintext grammar (CnModMaps player.inc/mission.inc): macro tokens in mixed
  // case, tab separators, junk decoration lines, and one MissionData section per trigger.
  const plaintext = `
[playerdata]
player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_ORANGE
player 1 #PLAYER_TYPE_human\t#TRIBE_TYPE_HUMAN_frank #PLAYER_COLOR_ID_green
player 2 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_SARACEN #PLAYER_COLOR_ID_BLACK
diplomacy 0 1 #DIPLOMACY_STATE_FRIEND
diplomacy 0 2 #DIPLOMACY_STATE_ENEMY
diplomacy 1 2 #DIPLOMACY_STATE_NEUTRAL
noseenfirstmessage 0 5

[playermisc]
nametribe 0 50
nametribeshort 0 60
playerneverdies 2
relationnotchangeable 0 2
relationhide 1 2
relationhidedetails 0 1
relationhide 3

[specialItems]

add 0 #SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE
add 0 #SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE
add 1 #SPECIAL_ITEM_TYPE_LETTER_TO_SET_GIVEN_HOUSE #HOUSE_TYPE_FIGHT_TOWER_01
add 2 #SPECIAL_ITEM_TYPE_NONE
add X #SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE
remove 0 #SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE

[misc_humannames]
setname	100	100
setname 101 101 
setname x 7

[misc_tradeagreement]

tradeagreement          769          #GOOD_TYPE_MEAD          1          #GOOD_TYPE_ARMOR_LEATHER          4
tradeagreement 900 #GOOD_TYPE_WHEAT 4 #GOOD_TYPE_AMULET_CRITICAL_HIT 1
tradeagreement 901 #GOOD_TYPE_NOTAGOOD 4 #GOOD_TYPE_GOLD 1

[MissionData]
debuginfo "StartText"
description 300
active 1
visible 0
goal "True"
result "PlayCutscene" 500 1
result "ExploreArea" 8 0 0 0

[MissionData]
debuginfo "Victory"
description -1
active 0
successfullif 2
goal "HumansDied" 100
goal "PlayerSeen" 0 2
result "MissionWon" 0
esult "AddTributeGoods" 15 "coin" 40

[MissionData]
debuginfo "goal 0"
visible 1
goal "True"
`;

  it('types the roster, diplomacy and mission headers; keeps opcodes lossless', () => {
    const script = extractMapScript(parseIniSections(plaintext), SRC);
    expect(script).toBeDefined();
    expect(script?.players).toEqual([
      { player: 0, type: 'human', tribeId: 1, colorId: 7 },
      { player: 1, type: 'human', tribeId: 2, colorId: 4 },
      { player: 2, type: 'ai', tribeId: 4, colorId: 9 },
    ]);
    expect(script?.diplomacy).toEqual([
      { from: 0, to: 1, state: 'friend' },
      { from: 0, to: 2, state: 'enemy' },
      { from: 1, to: 2, state: 'neutral' },
    ]);
    // Starting papers: the kind and house codes as logicdefines.inc resolves them, no house as 0.
    expect(script?.specialItems).toEqual([
      { player: 0, kind: 2, param: 0 },
      { player: 0, kind: 2, param: 0 },
      { player: 1, kind: 3, param: 41 },
    ]);
    expect(script?.relationFlags).toEqual([
      { kind: 'notChangeable', a: 0, b: 2 },
      { kind: 'hide', a: 1, b: 2 },
      { kind: 'hideDetails', a: 0, b: 1 },
      { kind: 'hide', a: 3, b: 0 }, // `relationhide 3`: the missing slot reads 0
    ]);
    // Every playermisc line and every line that made no row lands in misc with its section, in file order.
    expect(script?.misc.map((line) => [line.section, line.key, ...line.values])).toEqual([
      ['playerdata', 'noseenfirstmessage', '0', '5'],
      ['playermisc', 'nametribe', '0', '50'],
      ['playermisc', 'nametribeshort', '0', '60'],
      ['playermisc', 'playerneverdies', '2'],
      ['specialitems', 'add', '2', '#SPECIAL_ITEM_TYPE_NONE'],
      ['specialitems', 'add', 'X', '#SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE'],
      ['specialitems', 'remove', '0', '#SPECIAL_ITEM_TYPE_LETTER_TO_SET_ANY_HOUSE'],
      ['misc_humannames', 'setname', 'x', '7'],
      ['misc_tradeagreement', 'tradeagreement', '901', '#GOOD_TYPE_NOTAGOOD', '4', '#GOOD_TYPE_GOLD', '1'],
    ]);
    // The human-name rows are typed; a malformed one stays in misc rather than failing the map.
    expect(script?.humanNames).toEqual([
      { humanId: 100, stringId: 100 },
      { humanId: 101, stringId: 101 },
    ]);
    // Trade agreements resolve their goods through the GOOD_TYPE_* codes; an unknown macro drops the row.
    expect(script?.tradeAgreements).toEqual([
      { missionId: 769, giveGood: 43, giveAmount: 1, takeGood: 34, takeAmount: 4 },
      { missionId: 900, giveGood: 4, giveAmount: 4, takeGood: 54, takeAmount: 1 },
    ]);
    expect(script?.missions).toHaveLength(3);
    expect(script?.missions[0]).toMatchObject({
      debugName: 'StartText',
      descriptionStringId: 300,
      active: true,
      visible: false,
      goals: [{ key: 'goal', values: ['True'] }],
      results: [
        { key: 'result', values: ['PlayCutscene', '500', '1'] },
        { key: 'result', values: ['ExploreArea', '8', '0', '0', '0'] },
      ],
    });
    // The second trigger: successfullif typed, and the corpus's real `esult` typo kept lossless.
    expect(script?.missions[1]).toMatchObject({
      descriptionStringId: -1,
      active: false,
      successfullIf: 2,
      other: [{ key: 'esult', values: ['AddTributeGoods', '15', 'coin', '40'] }],
    });
    // The editor leaves out `description` for string 0, the map's first goal text.
    expect(script?.missions[2]).toMatchObject({ debugName: 'goal 0', descriptionStringId: 0, visible: true });
  });

  it('decodes the packed map.cif skin (macros already resolved to logicdefines codes)', () => {
    // Mirrors a real packed map.cif (multiplayer_104_militar): numeric codes, level-tagged sections.
    const lines: CifLine[] = [
      { level: 1, text: 'playerdata' },
      { level: 2, text: 'player 0 1 1 0' },
      { level: 2, text: 'player 1 2 1 7' },
      { level: 2, text: 'diplomacy 0 1 3' },
      { level: 1, text: 'specialitems' },
      { level: 2, text: 'add 1 3 1' },
    ];
    const script = extractMapScript(cifLinesToSections(lines), { file: 'x/map.cif' });
    expect(script?.players).toEqual([
      { player: 0, type: 'human', tribeId: 1, colorId: 0 },
      { player: 1, type: 'ai', tribeId: 1, colorId: 7 },
    ]);
    expect(script?.diplomacy).toEqual([{ from: 0, to: 1, state: 'enemy' }]);
    expect(script?.specialItems).toEqual([{ player: 1, kind: 3, param: 1 }]);
  });

  it('drops a malformed roster row to misc and keeps the first duplicate slot', () => {
    const text = `
[playerdata]
player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE
player 0 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED
player X #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED
player 3 99 #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED
player 4 #PLAYER_TYPE_AI 0 #PLAYER_COLOR_ID_RED
player 5 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK 99
......................................................................
`;
    const script = extractMapScript(parseIniSections(text), SRC);
    expect(script?.players).toEqual([{ player: 0, type: 'human', tribeId: 1, colorId: 0 }]);
    // The duplicate, the unparsable row, the unknown type row, the out-of-range tribe/colour
    // rows (which would otherwise fail the whole map at the final schema parse) and the decoration
    // line all stay lossless in misc instead of vanishing.
    expect(script?.misc.map((l) => l.key)).toEqual([
      'player',
      'player',
      'player',
      'player',
      'player',
      '......................................................................',
    ]);
  });

  it('returns undefined when no script section yields anything', () => {
    expect(extractMapScript(parseIniSections('[logiccontrol]\nmapsize 10 10\n'), SRC)).toBeUndefined();
  });

  it('types the [multiplayer] lobby table in the plaintext macro skin', () => {
    // Mirrors Magiczny_Las player.inc: per-slot options, a hidden scripted slot, and the corpus's
    // hand-wrapped continuation quirk (a bare #PLAYER_TYPE_NONE line) staying lossless in other.
    const text = `
[playerdata]
player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE

[multiplayer]
playeroption 0 #PLAYER_TYPE_HUMAN #PLAYER_TYPE_AI #PLAYER_TYPE_NONE
playeroption 1 #PLAYER_TYPE_HUMAN #PLAYER_TYPE_AI
#PLAYER_TYPE_NONE
playeroption 2 #PLAYER_TYPE_AI
playerhideinmenu 2
playerfixcolors 1
`;
    const script = extractMapScript(parseIniSections(text), SRC);
    expect(script?.multiplayer).toEqual({
      slotOptions: [
        { player: 0, allowed: ['human', 'ai', 'none'] },
        { player: 1, allowed: ['human', 'ai'] },
        { player: 2, allowed: ['ai'] },
      ],
      hiddenSlots: [2],
      fixedColors: true,
      other: [{ key: '#PLAYER_TYPE_NONE', values: [] }],
    });
  });

  it('types the [AIData] seat toggles and leaves the task program alone', () => {
    // Mirrors SPECJALNA- FORTECA's packed section: a blanket HAI_Disable per fortress seat beside the
    // authored tasks; the plaintext skin spells the header [aidata].
    const lines: CifLine[] = [
      { level: 1, text: 'playerdata' },
      { level: 2, text: 'player 0 1 1 0' },
      { level: 1, text: 'AIData' },
      { level: 2, text: 'HAI_Disable 6' },
      { level: 2, text: 'HAI_Disable 6' },
      { level: 2, text: 'AI_Disable 2' },
      { level: 2, text: 'HAI_DisableMilitary 3' },
      { level: 2, text: 'hai_disableroadbuild 3' },
      { level: 2, text: 'HAI_DisableHouseBuild 3 2' },
      { level: 2, text: 'HAI_Disable x' },
      { level: 2, text: 'AI_MainTask_Defend 6 10 100000 215 270 40 5 10' },
    ];
    const script = extractMapScript(cifLinesToSections(lines), { file: 'x/map.cif' });
    expect(script?.ai).toEqual([
      {
        player: 6,
        allDisabled: false,
        computerDisabled: true,
        disabledComputerModules: [],
        conditions: [],
        tasks: [
          { kind: 'defend', priority: 10, condition: 100000, x: 215, y: 270, range: 40, min: 5, max: 10 },
        ],
      },
      {
        player: 2,
        allDisabled: true,
        computerDisabled: false,
        disabledComputerModules: [],
        conditions: [],
        tasks: [],
      },
      {
        player: 3,
        allDisabled: false,
        computerDisabled: false,
        disabledComputerModules: ['military', 'roadBuild'],
        conditions: [],
        tasks: [],
      },
    ]);
    // A switch no reader decodes and a line that names no player are kept, not dropped.
    expect(script?.misc).toEqual([
      { section: 'aidata', key: 'HAI_DisableHouseBuild', values: ['3', '2'] },
      { section: 'aidata', key: 'HAI_Disable', values: ['x'] },
    ]);
  });

  it('keeps the computer master switch independent of individual capability switches', () => {
    const script = extractMapScript(
      cifLinesToSections([
        { level: 1, text: 'AIData' },
        { level: 2, text: 'HAI_DisableMilitary 1' },
        { level: 2, text: 'HAI_Disable 1' },
        { level: 2, text: 'HAI_DisableMilitary 1' },
        { level: 2, text: 'HAI_Disable 2' },
        { level: 2, text: 'HAI_DisableMilitary 2' },
      ]),
      { file: 'x/map.cif' },
    );
    expect(script?.ai).toEqual(
      [1, 2].map((player) => ({
        player,
        allDisabled: false,
        computerDisabled: true,
        disabledComputerModules: ['military'],
        conditions: [],
        tasks: [],
      })),
    );
  });

  it('types the scripted handler’s program the way the loader reads each line', () => {
    const lines: CifLine[] = [
      { level: 1, text: 'AIData' },
      { level: 2, text: 'AI_UnitLimit 6 10' },
      { level: 2, text: 'AI_MaxUnitLimit 6 0' },
      { level: 2, text: 'AI_SoldiersDefaultPosition 6 245 247 70' },
      { level: 2, text: 'AI_SetCondition_True 6 0' },
      { level: 2, text: 'AI_SetCondition_OnTime 6 1 2' },
      { level: 2, text: 'AI_SetCondition_OnConditions 6 4 0 1 0 2 3' },
      { level: 2, text: 'AI_SetCondition_OnConditionChangeDelayed 6 5 1 4 1 30' },
      { level: 2, text: 'AI_SetCondition_OnDiplomacyChange 6 6 0 0 6 3' },
      { level: 2, text: 'AI_SetCondition_OnCreatureInRange 7 0 0 245 247 70 20 1 1' },
      { level: 2, text: 'AI_SetCondition_OnHouseInRange 6 7 0 250 243 10 6 0 39 1' },
      { level: 2, text: 'AI_SetCondition_OnPlayerSeen 6 8 1 6 0' },
      { level: 2, text: 'AI_SetCondition_OnPlayerDead 6 9 0' },
      { level: 2, text: 'AI_SetCondition_OnNumberOfSoldiers 6 10 0 140 6' },
      { level: 2, text: 'AI_SetCondition_OnExternal 6 2 1' },
      { level: 2, text: 'AI_SetCondition_OnTimer 6 11 100 50 25' },
      { level: 2, text: 'AI_MainTask_Attack 7 100 3 407 263 120 0 0 289 254 1' },
      { level: 2, text: 'AI_MainTask_CreateCreatures 6 100 4 2 35 250 243 0 1 0' },
      // The loose maps sometimes drop the trailing `once`; the loader reads a missing int as 0.
      { level: 2, text: 'AI_MainTask_CreateCreatures 1 100 30 2 41 65 169 0 1' },
      { level: 2, text: 'AI_MainTask_ChangeDiplomacy 6 5 100000 0 3' },
      { level: 2, text: 'AI_MainTask_SelfDestroyPlayer 6 12' },
      // A slot past the table, and a negative range: both dropped, as the loader refuses the first
      // and the schema the second.
      { level: 2, text: 'AI_SetCondition_OnExternal 6 100 1' },
      { level: 2, text: 'AI_MainTask_Defend 6 10 100000 1 1 -5 0 0' },
    ];
    const script = extractMapScript(cifLinesToSections(lines), { file: 'x/map.cif' });
    expect(script?.ai).toEqual([
      {
        player: 6,
        allDisabled: false,
        computerDisabled: false,
        disabledComputerModules: [],
        unitLimit: 10,
        maxUnitLimit: 0,
        defaultPosition: { x: 245, y: 247, range: 70 },
        conditions: [
          { kind: 'true', slot: 0 },
          { kind: 'onTime', slot: 1, ticks: 1440 },
          { kind: 'onConditions', slot: 4, sticky: false, mode: 1, slots: [0, 2, 3] },
          {
            kind: 'onConditionChangeDelayed',
            slot: 5,
            sticky: true,
            source: 4,
            onActivation: true,
            delayTicks: 360,
          },
          { kind: 'onDiplomacyChange', slot: 6, sticky: false, from: 0, to: 6, state: 3 },
          {
            kind: 'onHouseInRange',
            slot: 7,
            sticky: false,
            x: 250,
            y: 243,
            range: 10,
            player: 6,
            enemiesOnly: false,
            houseType: 39,
            finishedOnly: true,
          },
          { kind: 'onPlayerSeen', slot: 8, sticky: true, seer: 6, seen: 0 },
          { kind: 'onPlayerDead', slot: 9, player: 0 },
          { kind: 'onNumberOfSoldiers', slot: 10, sticky: false, count: 140, player: 6 },
          { kind: 'onExternal', slot: 2, raised: true },
          { kind: 'onTimer', slot: 11, delayTicks: 100, activeTicks: 50, inactiveTicks: 25 },
        ],
        tasks: [
          {
            kind: 'createCreatures',
            priority: 100,
            condition: 4,
            tribe: 2,
            job: 35,
            x: 250,
            y: 243,
            missionId: 0,
            count: 1,
            once: false,
          },
          { kind: 'changeDiplomacy', priority: 5, condition: 100000, player: 0, state: 3 },
          { kind: 'selfDestroyPlayer', condition: 12 },
        ],
      },
      {
        player: 7,
        allDisabled: false,
        computerDisabled: false,
        disabledComputerModules: [],
        conditions: [
          {
            kind: 'onCreatureInRange',
            slot: 0,
            sticky: false,
            x: 245,
            y: 247,
            range: 70,
            player: 20,
            enemiesOnly: true,
            soldiersOnly: true,
          },
        ],
        tasks: [
          {
            kind: 'attack',
            priority: 100,
            condition: 3,
            x: 407,
            y: 263,
            range: 120,
            min: 0,
            max: 0,
            rallyX: 289,
            rallyY: 254,
            stance: 1,
          },
        ],
      },
      {
        player: 1,
        allDisabled: false,
        computerDisabled: false,
        disabledComputerModules: [],
        conditions: [],
        tasks: [
          {
            kind: 'createCreatures',
            priority: 100,
            condition: 30,
            tribe: 2,
            job: 41,
            x: 65,
            y: 169,
            missionId: 0,
            count: 1,
            once: false,
          },
        ],
      },
    ]);
  });

  it('types the [multiplayer] table in the packed numeric skin (a lobby-openable ai slot)', () => {
    // Mirrors the packed SPECJALNA- MOSTY NA RZECE map.cif: playerdata authors one human slot, but
    // playeroption offers human (1) on an ai slot too - the lobby's seat-eligibility table.
    const lines: CifLine[] = [
      { level: 1, text: 'playerdata' },
      { level: 2, text: 'player 0 1 1 0' },
      { level: 2, text: 'player 1 2 1 1' },
      { level: 1, text: 'multiplayer' },
      { level: 2, text: 'playeroption 0 1 2 0' },
      { level: 2, text: 'playeroption 1 1 2 0' },
    ];
    const script = extractMapScript(cifLinesToSections(lines), { file: 'x/map.cif' });
    expect(script?.multiplayer?.slotOptions).toEqual([
      { player: 0, allowed: ['human', 'ai', 'none'] },
      { player: 1, allowed: ['human', 'ai', 'none'] },
    ]);
    expect(script?.multiplayer?.hiddenSlots).toEqual([]);
    expect(script?.multiplayer?.fixedColors).toBeUndefined();
  });
});

it('extracts numeric map permissions and keeps unknown permission macros visible', () => {
  const script = extractMapScript(
    parseIniSections(`[allowedthings]
forbidgood 2 1 7
allowhouse 2 1 4
forbidjob 2 1 #UNKNOWN_JOB
`),
    SRC,
  );
  expect(script?.permissions).toEqual([
    { player: 2, tribe: 1, kind: 'good', typeId: 7, allowed: false },
    { player: 2, tribe: 1, kind: 'house', typeId: 4, allowed: true },
  ]);
  expect(script?.misc).toEqual([
    { section: 'allowedthings', key: 'forbidjob', values: ['2', '1', '#UNKNOWN_JOB'] },
  ]);
});

describe('extractMapScript [misc_weather]', () => {
  it('types the rectangles in file order, orders reversed corners and drops short rows', () => {
    const text = `
[misc_weather]

setsnowrectangle 0 0 40 40 35
setsandrectangle 90 12 30 60 700${' '}
setrainrectangle 10 20 30 5 20000
setfogrectangle 0 0 10 10 100
setrainrectangle 1 2 3 4
setsandrectangle a 0 10 10 100
`;
    expect(extractMapScript(parseIniSections(text), SRC)?.weather).toEqual([
      { weather: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 40, hy: 40 }, density: 35 },
      { weather: 'sand', min: { hx: 30, hy: 12 }, max: { hx: 90, hy: 60 }, density: 700 },
      { weather: 'rain', min: { hx: 10, hy: 5 }, max: { hx: 30, hy: 20 }, density: 20000 },
    ]);
  });

  it('emits a script for a map whose only payload is weather, and none for an empty section', () => {
    expect(
      extractMapScript(parseIniSections('[misc_weather]\nsetsandrectangle 0 0 8 8 100\n'), SRC),
    ).toBeDefined();
    expect(extractMapScript(parseIniSections('[misc_weather]\n'), SRC)).toBeUndefined();
  });
});

describe('extractMapScript [MissionData] macros', () => {
  it('reads a #define name in a goal or result line as its value, and leaves an unknown one', () => {
    const text = `
[MissionData]
goal "DiplomacyState" 0 8 #DIPLOMACY_STATE_ENEMY
result "SetDiplomacy" 10 0 #diplomacy_state_friend
result "SetDiplomacy" 10 0 #NO_SUCH_NAME
`;
    const [mission] = extractMapScript(parseIniSections(text), SRC)?.missions ?? [];
    expect(mission?.goals).toEqual([{ key: 'goal', values: ['DiplomacyState', '0', '8', '3'] }]);
    expect(mission?.results).toEqual([
      { key: 'result', values: ['SetDiplomacy', '10', '0', '1'] },
      { key: 'result', values: ['SetDiplomacy', '10', '0', '#NO_SUCH_NAME'] },
    ]);
  });
});

it('reads [MissionData] field names in any case, keeping quoted values and unknown fields', () => {
  const section = (spell: (key: string) => string) => `
[MissionData]
${spell('debuginfo')} "Start Quest"
${spell('description')} 4
${spell('active')} 1
${spell('visible')} 1
${spell('successfullif')} 1
${spell('goal')} "TimeOver" 5
${spell('goal')} "CheckGoods" 0 "Mixed Case" 3
${spell('result')} "SetMissionActive" 2 1
${spell('result')} "PlayCutscene" 7
Comment "kept as written"
`;
  const read = (spell: (key: string) => string) =>
    extractMapScript(parseIniSections(section(spell)), SRC)?.missions[0];
  const lower = read((key) => key);
  expect(lower).toMatchObject({
    debugName: 'Start Quest',
    descriptionStringId: 4,
    active: true,
    successfullIf: 1,
  });
  expect(lower?.goals[1]).toEqual({ key: 'goal', values: ['CheckGoods', '0', 'Mixed Case', '3'] });
  expect(lower?.other).toEqual([{ key: 'Comment', values: ['kept as written'] }]);
  expect(read((key) => key.toUpperCase())).toEqual(lower);
  expect(read((key) => key[0]?.toUpperCase() + key.slice(1))).toEqual(lower);
});

it('reads the keys of the other script sections in any case, as catalogue maps write them', () => {
  const script = (spell: (key: string) => string) => `
[playerdata]
${spell('player')} 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_ORANGE
${spell('diplomacy')} 0 1 #DIPLOMACY_STATE_ENEMY
[playermisc]
${spell('playerneverdies')} 0
[misc_humannames]
${spell('setname')} 100 7
`;
  const read = (spell: (key: string) => string) => {
    const parsed = extractMapScript(parseIniSections(script(spell)), SRC);
    if (parsed === undefined) throw new Error('no script');
    return parsed;
  };
  const { misc, ...rows } = read((key) => key);
  const { misc: spelledMisc, ...spelledRows } = read((key) => key[0]?.toUpperCase() + key.slice(1));
  expect(rows.players).toHaveLength(1);
  expect(spelledRows).toEqual(rows);
  expect([misc, spelledMisc]).toEqual([
    [{ section: 'playermisc', key: 'playerneverdies', values: ['0'] }],
    [{ section: 'playermisc', key: 'Playerneverdies', values: ['0'] }],
  ]);
});

describe('extractMapScript [MissionData] doubled closing quote', () => {
  it('reads every parameter from the bare quote on as 0', () => {
    const text = `
[MissionData]
result "SetHumanX" 4 "frank" "hero_sword_BJARNI"" 112 163 100 33 7
result "SetHumanX" 4 "viking" "heroine_bow_XENA" 111 162 100 33 12
`;
    expect(extractMapScript(parseIniSections(text), SRC)?.missions[0]?.results).toEqual([
      {
        key: 'result',
        values: ['SetHumanX', '4', 'frank', 'hero_sword_BJARNI', '0', '0', '0', '0', '0', '0'],
      },
      {
        key: 'result',
        values: ['SetHumanX', '4', 'viking', 'heroine_bow_XENA', '111', '162', '100', '33', '12'],
      },
    ]);
  });
});

describe('extractMapScript [misc_humangraphics]', () => {
  it('keeps every setpalette row in file order, in any key case, names lower-cased, one id stacking several', () => {
    const text = `
[misc_humangraphics] 
setpalette 100 "golden weapons"
SetPalette\t100 "Red Hero Shirt"
// setpalette 105 "grizzuOld"
setpalette 201  "Vik_WoMan_POW"
setpalette x "ghost"
setpalette 202
`;
    expect(extractMapScript(parseIniSections(text), SRC)?.humanPalettes).toEqual([
      { humanId: 100, recipe: 'golden weapons' },
      { humanId: 100, recipe: 'red hero shirt' },
      { humanId: 201, recipe: 'vik_woman_pow' },
    ]);
  });

  it('reads no palette from a setpalette written under [misc_humannames], which reads setname only', () => {
    const text = '[misc_humannames]\nsetname 250 250\nsetpalette 250 "Vik_WoMan_POW"\n';
    const script = extractMapScript(parseIniSections(text), SRC);
    expect(script?.humanNames).toEqual([{ humanId: 250, stringId: 250 }]);
    expect(script?.humanPalettes).toEqual([]);
    expect(script?.misc).toEqual([
      { section: 'misc_humannames', key: 'setpalette', values: ['250', 'Vik_WoMan_POW'] },
    ]);
  });

  it('reads the packed map.cif skin the same way', () => {
    const lines: CifLine[] = [
      { level: 1, text: 'misc_humangraphics' },
      { level: 2, text: 'setpalette 30 "hero_hatschi"' },
    ];
    expect(extractMapScript(cifLinesToSections(lines), { file: 'x/map.cif' })?.humanPalettes).toEqual([
      { humanId: 30, recipe: 'hero_hatschi' },
    ]);
  });
});

describe('extractMapScript [misc_multiplayer_goals]', () => {
  /** `GOOD_TYPE_GOLD` in the owned copy's `logicdefines.inc`. */
  const GOLD = 7;

  it('types each goal row in file order, in any key case', () => {
    const text = `
[misc_multiplayer_goals]
goalwonbymission
GoalLostByMission
goalwonwheninhabitants 40 1
goalwonwheninhabitants 25
goalwonwhengoods #GOOD_TYPE_GOLD 50 12 3 7
goalwonwhengoods
goalwonbydance 4
`;
    expect(extractMapScript(parseIniSections(text), SRC)?.multiplayerGoals).toEqual([
      { kind: 'wonByMission' },
      { kind: 'lostByMission' },
      { kind: 'inhabitants', count: 40, soldiers: true },
      { kind: 'inhabitants', count: 25, soldiers: false },
      {
        kind: 'goods',
        goods: [
          { good: GOLD, amount: 50 },
          { good: 12, amount: 3 },
          { good: 7, amount: 0 },
        ],
      },
      { kind: 'goods', goods: [] },
    ]);
  });

  it('stops a goods row at eight pairs and at the first word, and the table at nineteen rows', () => {
    const pairs = Array.from({ length: 10 }, (_, i) => `${i} 1`).join(' ');
    const rows = Array.from({ length: 25 }, () => 'goalwonbymission').join('\n');
    const goods = extractMapScript(
      parseIniSections(`[misc_multiplayer_goals]\ngoalwonwhengoods ${pairs}\ngoalwonwhengoods 3 2 x 4 5\n`),
      SRC,
    )?.multiplayerGoals;
    expect(goods?.[0]).toEqual({
      kind: 'goods',
      goods: Array.from({ length: 8 }, (_, good) => ({ good, amount: 1 })),
    });
    expect(goods?.[1]).toEqual({ kind: 'goods', goods: [{ good: 3, amount: 2 }] });
    const table = extractMapScript(parseIniSections(`[misc_multiplayer_goals]\n${rows}\n`), SRC);
    expect(table?.multiplayerGoals).toHaveLength(19);
  });

  it('keeps an empty section apart from a missing one, from the packed skin too', () => {
    expect(extractMapScript(parseIniSections('[misc_multiplayer_goals]\n'), SRC)?.multiplayerGoals).toEqual(
      [],
    );
    expect(
      extractMapScript(parseIniSections('[playerdata]\nnoseenfirstmessage 0 5\n'), SRC)?.multiplayerGoals,
    ).toBeUndefined();
    const lines: CifLine[] = [
      { level: 1, text: 'misc_multiplayer_goals' },
      { level: 2, text: 'goalwonbymission' },
    ];
    expect(extractMapScript(cifLinesToSections(lines), SRC)?.multiplayerGoals).toEqual([
      { kind: 'wonByMission' },
    ]);
  });
});

it('reads a key that names an inherited member as an unknown line, not as a row', () => {
  const script = extractMapScript(
    parseIniSections(
      '[playerdata]\nplayer 0 1 1 0\n[misc_weather]\nconstructor 1 2 3 4 5\ntoString 1 2 3 4 5\n' +
        '[AIData]\nconstructor 0 2\n[allowedthings]\nconstructor 0 1 2\n[playermisc]\nconstructor 0 1\n',
    ),
    SRC,
  );
  expect(script?.players).toHaveLength(1);
  expect([script?.weather, script?.ai, script?.permissions, script?.relationFlags]).toEqual([
    [],
    [],
    undefined,
    [],
  ]);
  expect(script?.misc.map((line) => `${line.section} ${line.key}`)).toEqual([
    'misc_weather constructor',
    'misc_weather toString',
    'aidata constructor',
    'allowedthings constructor',
    'playermisc constructor',
  ]);
});

it('keeps a line with an integer no number holds exactly unread instead of losing the script', () => {
  const huge = '99999999999999999999';
  const script = extractMapScript(
    parseIniSections(
      `[playerdata]\nplayer 0 1 1 0\ndiplomacy ${huge} 0 1\n[misc_humannames]\nsetname ${huge} 1\n` +
        `[AIData]\nAI_MainTask_Defend 0 1 0 4 4 ${huge} 0 0\n[misc_multiplayer_goals]\ngoalwonwheninhabitants ${huge} 0\n` +
        `[misc_weather]\nsetrainrectangle 0 0 4 4 ${huge}\n[MissionData]\ndescription ${huge}\nsuccessfullif ${huge}\n`,
    ),
    SRC,
  );
  expect(script?.players).toHaveLength(1);
  expect(script?.misc.map((line) => `${line.section} ${line.key}`)).toEqual([
    'playerdata diplomacy',
    'misc_humannames setname',
    'aidata AI_MainTask_Defend',
    'misc_multiplayer_goals goalwonwheninhabitants',
    'misc_weather setrainrectangle',
  ]);
  expect([script?.ai, script?.multiplayerGoals, script?.weather, script?.humanNames]).toEqual([
    [],
    [],
    [],
    [],
  ]);
  expect(script?.missions).toMatchObject([{ descriptionStringId: 0 }]);
});

it.each(['#PLAYER_TYPE_NONE', '0'])('preserves a closed authored player (%s)', (type) => {
  const script = extractMapScript(parseIniSections(`[playerdata]\nplayer 2 ${type} 1 4\n`), SRC);
  expect(script?.players).toEqual([{ player: 2, type: 'none', tribeId: 1, colorId: 4 }]);
  expect(script?.misc).toEqual([]);
});
