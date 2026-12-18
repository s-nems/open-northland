import type { MissionQuestion } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { missionCounters } from '../../../src/components/index.js';
import { components, playerCommand, Simulation } from '../../../src/index.js';
import type { MissionDefinition, MissionResultOp } from '../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { testContent } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import { enableMissions, failedResultsNow, LOAD_PASS, MAP_NODES, PASS_TICKS, roundTrip } from './support.js';

const OWNER = 0;
const RIVAL = 1;
const QUESTION = 0;
const SWORDS = 0;
const BOWS = 1;
const TITLE = 50;
/** The counter each answer adds to, by answer. */
const ANSWERS = { [SWORDS]: 0, [BOWS]: 1 } as const;

const question = (over: Partial<MissionQuestion> = {}): MissionQuestion => ({
  titleStringId: TITLE,
  answers: [{ stringId: 51, icon: 'sword' }, { stringId: 52 }],
  ...over,
});

const rule = (goals: MissionDefinition['goals'], results: readonly MissionResultOp[]): MissionDefinition => ({
  successfullIf: SUCCESSFUL_IF.all,
  active: true,
  visible: false,
  goals,
  results,
});

const counting = (answer: keyof typeof ANSWERS, player = OWNER): MissionDefinition =>
  rule(
    [{ opcode: 'QuestionAnswered', question: QUESTION, answer, player }],
    [{ opcode: 'AddToCounter', counter: ANSWERS[answer], amount: 1 }],
  );

function questionSim(
  opening: readonly MissionResultOp[],
  definition: MissionQuestion = question(),
): Simulation {
  const sim = new Simulation({
    seed: 1,
    content: testContent(),
    map: grassNodeMap(MAP_NODES, MAP_NODES),
    missions: {
      missions: [rule([], opening), counting(SWORDS), counting(BOWS)],
      counters: [0, 0],
      questions: [definition],
    },
  });
  enableMissions(sim);
  sim.run(LOAD_PASS);
  return sim;
}

function answer(sim: Simulation, player: number, picked: number, as = player): void {
  sim.enqueue(playerCommand(as, { kind: 'answerQuestion', player, question: QUESTION, answer: picked }));
  sim.run(1);
}

const counted = (sim: Simulation): readonly number[] => [...missionCounters(sim.world)];

describe('a question of the map', () => {
  it('stays open for the seat asked until it answers, and fires the rule of that answer on its tick', () => {
    const sim = questionSim([{ opcode: 'AskQuestion', question: QUESTION, player: OWNER }]);
    expect(sim.openQuestions(OWNER)).toEqual([
      {
        question: QUESTION,
        askedTick: expect.any(Number),
        titleStringId: TITLE,
        textStringId: null,
        picture: null,
        answers: [
          { stringId: 51, icon: 'sword' },
          { stringId: 52, icon: null },
        ],
      },
    ]);
    expect(sim.openQuestions(RIVAL)).toEqual([]);
    sim.run(PASS_TICKS);
    expect(roundTrip(sim).openQuestions(OWNER)).toHaveLength(1);
    answer(sim, OWNER, BOWS);
    expect(counted(sim)).toEqual([0, 1]);
    expect(sim.openQuestions(OWNER)).toEqual([]);
    answer(sim, OWNER, SWORDS);
    expect(counted(sim)).toEqual([0, 1]);
  });

  it('takes no answer it lacks, none of a seat it did not ask, nor one sent for another seat', () => {
    const sim = questionSim([{ opcode: 'AskQuestion', question: QUESTION, player: OWNER }]);
    answer(sim, OWNER, 2);
    answer(sim, RIVAL, SWORDS);
    answer(sim, OWNER, SWORDS, RIVAL);
    expect(counted(sim)).toEqual([0, 0]);
    expect(sim.openQuestions(OWNER)).toHaveLength(1);
  });

  it('is answered by a computer seat with the answer the question names for it, at the next judging', () => {
    const asking: MissionResultOp = { opcode: 'AskQuestion', question: QUESTION, player: OWNER };
    for (const [definition, picks] of [
      [question({ computerAnswer: BOWS }), [0, 1]],
      [question(), [0, 0]],
    ] as const) {
      const sim = questionSim([asking], definition);
      sim.world.add(sim.world.create(), components.AiControl, {
        player: OWNER,
        modules: components.computerModuleEnables(),
        computerEnabled: true,
        mapAiEnabled: false,
        difficulty: 'hard',
      });
      sim.run(PASS_TICKS);
      expect(counted(sim)).toEqual(picks);
      expect(sim.openQuestions(OWNER)).toHaveLength(picks[1] === 1 ? 0 : 1);
    }
  });

  it('reports a line that names a question the script lacks', () => {
    const sim = questionSim([{ opcode: 'AskQuestion', question: 3, player: OWNER }]);
    expect(failedResultsNow(sim)).toEqual(['AskQuestion']);
  });
});
