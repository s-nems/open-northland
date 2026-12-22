import {
  decodeOriginalGoal,
  decodeOriginalResult,
  MapScript,
  PLAYER_COLOR_NAMES,
} from '@open-northland/data';
import { lowerScript, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { liftScript } from '../../src/script/lift.js';
import { CONVERSION_VIEW, TABLES } from '../support/maps.js';
import { LATTICE, liftIni, ruleOf, scriptOf } from '../support/script.js';

/** The script the game reads of the lifted document of `ini`, over the test content, and the lift's
 *  report; a script with a lobby table as a map listed for multiplayer's. */
function relowered(ini: string) {
  const { document, report } = liftIni(ini);
  return {
    ...lowerScript(document, CONVERSION_VIEW.joins, { multiplayer: document.lobby !== undefined }),
    report,
  };
}

const lines = (rows: readonly { readonly key: string; readonly values: readonly string[] }[]) =>
  rows.map(({ key, values }) => `${key} ${values.join(' ')}`);

describe('a lifted script, lowered', () => {
  it('gives back the rows the typed form holds, and none of the rows it counts as lost or dropped', () => {
    const ini =
      '[playerdata]\nplayer 0 1 1 0\nplayer 1 2 2 4\nplayer 21 2 1 3\nplayer 2 1 99 5\n' +
      'diplomacy 0 1 3\ndiplomacy 1 0 1\ndiplomacy 0 21 3\ndiplomacy 1 1 1\n' +
      '[playermisc]\nnametribe 0 50\nplayerneverdies 1\nrelationhide 0 1\nnoseenfirstmessage 0 1\n' +
      'relationnotchangeable 0 23\n' +
      '[specialItems]\nadd 0 1\nadd 0 3 2\nadd 0 3 77\n' +
      '[allowedthings]\nforbidjob 0 1 8\nallowhouse 1 2 3\nforbidgood 0 1 99\n' +
      '[misc_tradeagreement]\ntradeagreement 5 1 2 2 1\ntradeagreement 5 9 1 1 1\n' +
      '[misc_humannames]\nsetname 7 60\n[misc_humangraphics]\nsetpalette 7 "lion01"\n' +
      '[misc_weather]\nsetrainrectangle 1 2 9 8 500\nsetsnowrectangle 0 0 4 4 90000\n' +
      '[multiplayer]\nplayeroption 0 1 2\nplayeroption 21 1\nplayerfixcolors 1\n' +
      '[misc_multiplayer_goals]\ngoalwonwhengoods 1 50 2 10\ngoalwonwhengoods 99 5\ngoalwonbymission\n';
    const { script: source } = scriptOf(ini);
    const { script, report } = relowered(ini);
    const [seat0, seat1] = source.players;
    expect(script.players).toEqual([seat0, seat1]);
    expect(script.diplomacy).toEqual(source.diplomacy.slice(0, 2));
    expect(script.relationFlags).toEqual([{ kind: 'hide', a: 0, b: 1 }]);
    expect(script.specialItems).toEqual(source.specialItems.slice(0, 2));
    expect(script.permissions).toEqual([source.permissions?.[0]]);
    expect(script.tradeAgreements).toEqual([source.tradeAgreements[0]]);
    expect(script.humanNames).toEqual(source.humanNames);
    expect(script.humanPalettes).toEqual(source.humanPalettes);
    expect(script.weather).toEqual([source.weather[0]]);
    expect(script.multiplayer).toEqual({
      slotOptions: [source.multiplayer?.slotOptions[0]],
      hiddenSlots: [],
      fixedColors: true,
      other: [],
    });
    const [goods, , byMission] = source.multiplayerGoals ?? [];
    expect(script.multiplayerGoals).toEqual([goods, byMission]);
    expect(lines(script.misc)).toEqual(['nametribe 0 50', 'playerneverdies 1']);
    expect(report.lost).toEqual({
      // Player 21 in the roster and the lobby.
      seatPastSeats: 2,
      // A seat's tribe, a paper's house type, a trade's good and a victory good the content lacks.
      nameWithoutRecord: 4,
      // A weather density past full.
      valueOutOfRange: 1,
      allowRow: 1,
    });
    // A stance toward player 20 and a lock toward player 23, which the game sets for seats only.
    expect(report.dropped).toEqual({
      relationOfNoSeat: 2,
      pairOfOneSeat: 1,
      banOfNothing: 1,
      undecodedLine: 1,
    });
  });

  it('carries a color past the original ten through the game script and back', () => {
    const { document } = liftIni('[playerdata]\nplayer 0 1 1 0\n');
    const widened = ScriptDocument.parse({
      ...document,
      seats: document.seats.map((entry) => ({ ...entry, color: 'azure' })),
    });
    const { script } = lowerScript(widened, CONVERSION_VIEW.joins);
    expect(MapScript.parse(script).players.map((row) => row.colorId)).toEqual([
      PLAYER_COLOR_NAMES.indexOf('azure'),
    ]);
    const rows = { ...script, missions: [] };
    const back = liftScript(
      { id: 'wyspa', script: rows, entities: undefined, lattice: LATTICE },
      TABLES.script,
    );
    expect(back.document.seats.map((entry) => entry.color)).toEqual(['azure']);
  });

  it('gives back the program the mission decoder read', () => {
    const ini =
      '[playerdata]\nplayer 0 1 1 0\n' +
      ruleOf(
        'active 1',
        'successfullif 1',
        'goal "TimeGone" 30',
        'goal "FindPosByHumans" 200 12 8 4',
        'result "SetHumanX" 0 "viking" "collector" 6 4 201 0 8',
        'result "ExploreArea" 0 3 3 9',
        'result "NoSuchResult" 1 2',
        'result "ActivateMission" 0',
      );
    const [source] = scriptOf(ini).script.missions;
    const [mission] = relowered(ini).script.missions;
    expect(mission).toMatchObject({ active: true, successfullIf: 1, descriptionStringId: -1 });
    expect(mission?.goals).toEqual(source?.goals.map((line) => decodeOriginalGoal(line)));
    // The game does nothing for a result it does not know, so the lowered rule has none there.
    const known = source?.results.filter((line) => line.values[0] !== 'NoSuchResult');
    expect(mission?.results).toEqual(known?.map((line) => decodeOriginalResult(line)));
  });

  it('lowers the typed rows in the order the game read them, the lost ones left out', () => {
    const ini =
      '[playerdata]\nplayer 0 1 1 0\n' +
      '[AIData]\nAI_SetCondition_OnTime 0 1 3\nAI_MainTask_SelfDestroyPlayer 0 1\n' +
      'AI_MainTask_CreateCreatures 0 5 1 1 51 4 4 0 2 1\nAI_MainTask_Defend 0 1 1 4 4 3 1 2\n' +
      'AI_MainTask_CreateCreatures 0 5 1 3 31 4 4 4294967296 1 0\n' +
      '[misc_weather]\nsetrainrectangle 1 2 9 8 500\nsetsnowrectangle 0 0 4 4 90000\nsetrainrectangle 1 1 2 2 10\n' +
      '[specialItems]\nadd 0 3 77\nadd 0 1\n' +
      '[misc_tradeagreement]\ntradeagreement 5 1 2 2 1\ntradeagreement 5 9 1 1 1\ntradeagreement 5 2 1 1 1\n' +
      ruleOf('successfullif 7', 'goal "TimeGone" 5');
    const { script: source } = scriptOf(ini);
    const { script, report } = relowered(ini);
    expect(script.ai[0]?.conditions).toEqual(source.ai[0]?.conditions);
    // The trader 51 has no slug of its own and the last task a number no group holds.
    const [first, , defend] = source.ai[0]?.tasks ?? [];
    expect(script.ai[0]?.tasks).toEqual([first, defend]);
    expect(script.weather).toEqual([source.weather[0], source.weather[2]]);
    expect(script.specialItems).toEqual([source.specialItems[1]]);
    expect(script.tradeAgreements).toEqual([source.tradeAgreements[0], source.tradeAgreements[2]]);
    expect(report.lost).toEqual({ nameWithoutRecord: 3, valueOutOfRange: 2 });
    // Original behavior: a rule whose code is none of 0..3 holds for no count of conditions; every
    // condition and a false one hold for none either.
    expect(script.missions[0]).toMatchObject({ successfullIf: 0 });
    expect(script.missions[0]?.goals).toEqual([{ opcode: 'TimeGone', seconds: 5 }, { opcode: 'False' }]);
  });

  it('lowers a plan task that makes a monster or a hero', () => {
    const ini =
      '[AIData]\nAI_SetCondition_True 0 0\n' +
      'AI_MainTask_CreateCreatures 0 1 0 42 30 4 4 0 2 0\n' +
      'AI_MainTask_CreateCreatures 0 1 0 1 42 4 4 0 2 0\n';
    const { script, report } = relowered(ini);
    expect(script.ai[0]?.tasks).toMatchObject([
      { kind: 'createCreatures', tribe: 42, species: 8 },
      { kind: 'createCreatures', tribe: 1, hero: 3 },
    ]);
    expect(report.lost).toEqual({});
  });

  it('gives each house its trades in the order the source wrote them', () => {
    // The placed house makes the group of number 1 first, so the trades lower in another order
    // than the source's.
    const ini =
      '[StaticObjects]\nsethouse 0 "viking home" 0 1 4 4 1\n' +
      '[misc_tradeagreement]\ntradeagreement 2 1 2 2 1\ntradeagreement 2 2 1 2 1\n' +
      'tradeagreement 1 2 1 1 1\ntradeagreement 2 2 3 1 1\n';
    const { script: source } = scriptOf(ini);
    const { script } = relowered(ini);
    const ofHouse = (rows: typeof source.tradeAgreements, house: number) =>
      rows.filter((row) => row.missionId === house);
    expect(script.tradeAgreements.map((row) => row.missionId)).toEqual([1, 2, 2, 2]);
    expect(ofHouse(script.tradeAgreements, 2)).toEqual(ofHouse(source.tradeAgreements, 2));
    expect(ofHouse(script.tradeAgreements, 1)).toEqual(ofHouse(source.tradeAgreements, 1));
  });
});
