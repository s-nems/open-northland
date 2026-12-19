import {
  ANIMAL_AGE_JOBS,
  buildingLooks,
  contentJoins,
  decodeOriginalGoal,
  decodeOriginalResult,
  MISSION_GOALS,
  MISSION_PARAMS,
  MISSION_RESULTS,
  type MissionParamKind,
  NAMED_SEAT_PLAYER,
  RESULTS_NOT_RUN,
} from '@open-northland/data';
import { type LinePick, lowerScript, RESULT_IMPORTS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { CONVERSION_VIEW, DUSK, DUSK_ENTRY } from '../support/maps.js';
import { liftIni, ruleOf } from '../support/script.js';

/** The results a line is imported from and lowered as another result of its kind, which the game
 *  runs alike. */
const LOWERED_AS: Readonly<Record<string, string>> = {
  ChangeMissionIdOfHumanInRange: 'ChangeHumanObjectIdInArea',
};
/** The results that make people: the script has no seats, so a line names its people and pins them. */
const MAKES_PEOPLE: ReadonlySet<string> = new Set(['SetHuman', 'SetHumanX', 'SetVehicle']);

/**
 * A token of an original line for each kind of parameter: a name the test content has a record of, a
 * seat, and numbers every field of that kind stores. One line a script, so a number is free to be a
 * buildings group in one kind and an animals group in another.
 */
const TOKENS: Readonly<Record<MissionParamKind, readonly string[]>> = {
  player: ['1'],
  otherPlayer: ['2'],
  tribeName: ['viking'],
  jobName: ['collector'],
  vehicleTypeName: ['handcart'],
  goodName: ['stone'],
  amount: ['3'],
  level: ['1'],
  range: ['4'],
  humanId: ['5'],
  otherHumanId: ['6'],
  vehicleId: ['7'],
  otherVehicleId: ['8'],
  objectId: ['9'],
  houseTypeName: ['home_level_00'],
  point: ['4', '6'],
  landscapeName: ['tree pine'],
  houseName: ['viking home'],
  builtFlag: ['1'],
  // The one rule of the script: the line names it.
  missionIndex: ['0'],
  mapId: ['2'],
  externalFlag: ['5'],
  diplomacyName: ['enemy'],
  soundId: ['6'],
  stringId: ['7'],
  tributeSlot: ['8'],
  behaviourFlags: ['9'],
  captainFlag: ['1'],
  campaignId: ['3'],
  flag: ['1'],
  replayFlag: ['1'],
  cutsceneId: ['10'],
  seconds: ['11'],
  index: ['2'],
  extra: ['3'],
};

/** The tokens of a line that stores another value than the kind's token: an animal's age is its job. */
const ROW_TOKENS: Readonly<Record<string, Partial<Record<MissionParamKind, readonly string[]>>>> = {
  SetAnimal: { jobName: [ANIMAL_AGE_JOBS.adult] },
  SetVertexColor: { amount: [String(DUSK_ENTRY)] },
  SetVertexColorOnLand: { amount: [String(DUSK_ENTRY)] },
};
/** The results that tint by a vertex colour entry, which the format stores and lowers as the entry's
 *  colour in the content's palette. */
const TINTS: ReadonlySet<string> = new Set(['SetVertexColor', 'SetVertexColorOnLand']);
/** What the house of {@link TOKENS} at their level reaches the game as: the look of its record. */
const HOUSE_LOOK = { ref: 'look', houseType: 'home_level_01', set: 'viking', stage: 0 };

/** The original's line of `row`: its name, then a token for each parameter. */
const lineOf = (row: readonly string[]): string[] => [
  row[0] ?? '',
  ...row.slice(1).flatMap((kind) => {
    if (!(kind in MISSION_PARAMS)) throw new Error(`no token for ${kind}`);
    const param = kind as MissionParamKind;
    return ROW_TOKENS[row[0] ?? '']?.[param] ?? TOKENS[param];
  }),
];

/** A line as a map's plaintext script writes it: its name and its names quoted. */
const written = (key: string, tokens: readonly string[]): string =>
  `${key} ${tokens.map((token) => (/^-?\d+$/.test(token) ? token : `"${token}"`)).join(' ')}`;

/** The one rule of the script of `line`, lifted into a document and lowered as the game reads it. */
function throughTheFormat(line: string) {
  const lifted = liftIni(ruleOf(line));
  expect(lifted.report.resolvedLines, line).toEqual([]);
  const [rule] = lowerScript(lifted.document, CONVERSION_VIEW.joins).script.missions;
  return rule;
}

describe('every kind of the original, lifted and lowered', () => {
  it('gives the goal the original reads of its own line', () => {
    for (const row of MISSION_GOALS) {
      const tokens = lineOf(row);
      const line = written('goal', tokens);
      expect(throughTheFormat(line)?.goals, line).toEqual([
        decodeOriginalGoal({ key: 'goal', values: tokens }),
      ]);
    }
  });

  it('gives the result the original reads of its own line, of every result the game runs, a parameter it does not read as the format lowers it', () => {
    const notRun: readonly string[] = RESULTS_NOT_RUN;
    const imports: Readonly<Partial<Record<string, LinePick>>> = RESULT_IMPORTS;
    for (const row of MISSION_RESULTS) {
      const tokens = lineOf(row);
      const line = written('result', tokens);
      const decoded = decodeOriginalResult({ key: 'result', values: tokens });
      if (notRun.includes(decoded.opcode)) continue;
      const opcode = LOWERED_AS[decoded.opcode] ?? decoded.opcode;
      const unread = imports[decoded.opcode]?.unreadParams;
      const house = 'houseName' in decoded ? { houseName: HOUSE_LOOK } : {};
      const pinned = MAKES_PEOPLE.has(opcode) ? { pinned: true } : {};
      const tint = TINTS.has(opcode) ? { amount: DUSK } : {};
      // A sound or page line names no seat, which our seat field lowers as every seat.
      const heard = opcode === 'PlaySound' || opcode === 'PlayCutscene' ? { player: NAMED_SEAT_PLAYER } : {};
      // The original's send is never peaceful.
      const sent = opcode === 'SendHuman' ? { peaceful: false } : {};
      expect(throughTheFormat(line)?.results, line).toEqual([
        { ...decoded, ...unread, opcode, ...house, ...pinned, ...tint, ...heard, ...sent },
      ]);
    }
  });

  it("names a house by the look of the record the original's name and level join", () => {
    const [name = ''] = TOKENS.houseName;
    const level = Number(TOKENS.level[0]);
    const joined = contentJoins(CONVERSION_VIEW.joins).buildingBob(name, level);
    expect(joined).toBeDefined();
    expect(buildingLooks(CONVERSION_VIEW.joins).resolve(HOUSE_LOOK)).toMatchObject({
      typeId: joined?.typeId,
      tribeId: joined?.tribeId,
      editName: joined?.editName,
      level,
    });
  });
});
