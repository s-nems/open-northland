import { type MissionDefinition, type MissionGoalOp, SUCCESSFUL_IF } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { openingBriefings, ownWinMission } from '../../../src/game/map/duel-goal.js';

const SEAT = 0;
const OPPONENT = 1;

const mission = (change: Partial<MissionDefinition>): MissionDefinition => ({
  active: true,
  visible: false,
  successfullIf: SUCCESSFUL_IF.all,
  goals: [],
  results: [],
  ...change,
});
const told = (change: Partial<MissionDefinition> = {}) =>
  mission({ visible: true, description: 7, ...change });
const win = (goals: readonly MissionGoalOp[], change: Partial<MissionDefinition> = {}) =>
  mission({ goals, results: [{ opcode: 'MissionWon', player: SEAT }], ...change });
const treasures: MissionGoalOp = { opcode: 'CounterIs', counter: 3, comparison: 'atLeast', value: 10 };

describe('the win a map gives besides defeating the opponent', () => {
  it('is told by the seat’s own goal text ahead of everybody’s, and never by the opponent’s', () => {
    const everybody = told();
    const theirs = told({ descriptionPlayer: OPPONENT });
    const own = told({ descriptionPlayer: SEAT });
    expect(ownWinMission({ missions: [win([treasures]), theirs, everybody, own] }, SEAT)).toBe(3);
    expect(ownWinMission({ missions: [win([treasures]), theirs, everybody] }, SEAT)).toBe(2);
    expect(ownWinMission({ missions: [win([treasures]), theirs, told({ active: false })] }, SEAT)).toBeNull();
  });

  it('is none where the script only writes out the defeat', () => {
    const defeats = [
      win([{ opcode: 'PlayerDied', player: OPPONENT }]),
      win([{ opcode: 'Population', player: OPPONENT, amount: 1 }], { successfullIf: SUCCESSFUL_IF.none }),
      win([{ opcode: 'Population', player: OPPONENT, amount: 1, negated: true }]),
      win([{ opcode: 'IsMissionDone', missionIndex: 0 }]),
    ];
    for (const defeat of defeats) expect(ownWinMission({ missions: [defeat, told()] }, SEAT)).toBeNull();
    expect(ownWinMission(undefined, SEAT)).toBeNull();
    const settled = win([{ opcode: 'Population', player: SEAT, amount: 50 }]);
    expect(ownWinMission({ missions: [settled, told()] }, SEAT)).toBe(1);
  });

  it('is found through the missions the win waits for', () => {
    const missions = [
      win([{ opcode: 'IsMissionDone', missionIndex: 1 }]),
      mission({ goals: [treasures] }),
      told(),
    ];
    expect(ownWinMission({ missions }, SEAT)).toBe(2);
  });
});

describe('the briefings a map opens with', () => {
  it('are those that wait for nothing', () => {
    const shows = { results: [{ opcode: 'PlayCutscene', cutscene: 500, replay: true } as const] };
    const missions = [
      mission({ goals: [{ opcode: 'True' }], ...shows }),
      mission({ goals: [{ opcode: 'TimeGone', seconds: 1 }], ...shows }),
      mission({ goals: [{ opcode: 'True' }], active: false, ...shows }),
      mission({ goals: [{ opcode: 'True' }] }),
    ];
    expect([...openingBriefings({ missions })]).toEqual([0]);
  });
});
