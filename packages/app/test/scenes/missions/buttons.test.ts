import { components, playerCommand, type Simulation, TICKS_PER_SECOND } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { expect, it } from 'vitest';
import {
  buttonsScene,
  CALLS_COUNTER,
  COUNCIL_BUTTON,
  GIFT_BUTTON,
  GIFT_QUESTION,
  REINFORCEMENTS_BUTTON,
  REINFORCEMENTS_WAIT_SECONDS,
} from '../../../src/scenes/missions/buttons.js';
import { createSceneSim } from '../../../src/scenes/runtime.js';
import { sceneAcceptance } from '../scene-case.js';

sceneAcceptance(buttonsScene, import.meta.url);

/** The scene enables its script from tick 0, so the load pass shows the buttons on tick 1. */
const LOAD_PASS = 1;

function press(sim: Simulation, button: number): void {
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'pressButton', player: HUMAN_PLAYER, button }));
  sim.step();
}

const called = (sim: Simulation): number | undefined => components.missionCounters(sim.world)[CALLS_COUNTER];

/** The panel's press end to end: the seat command fires the waiting rule on its own tick. */
it('a call for reinforcements is answered at once, then waits out its seconds', () => {
  const sim = createSceneSim(buttonsScene);
  sim.run(LOAD_PASS);
  press(sim, REINFORCEMENTS_BUTTON);
  expect(called(sim)).toBe(1);
  press(sim, REINFORCEMENTS_BUTTON);
  expect(called(sim)).toBe(1);
  sim.run(REINFORCEMENTS_WAIT_SECONDS * TICKS_PER_SECOND);
  press(sim, REINFORCEMENTS_BUTTON);
  expect(called(sim)).toBe(2);
});

it('taking the gift removes its button and unlocks the council', () => {
  const sim = createSceneSim(buttonsScene);
  sim.run(LOAD_PASS);
  press(sim, GIFT_BUTTON);
  const shown = sim.shownButtons(HUMAN_PLAYER);
  expect(shown.map((button) => button.button)).not.toContain(GIFT_BUTTON);
  expect(shown.find((button) => button.button === COUNCIL_BUTTON)?.locked).toBe(false);
});

it("the gift asks how to arm the elders' man, and the answer brings him at once", () => {
  const sim = createSceneSim(buttonsScene);
  sim.run(LOAD_PASS);
  press(sim, GIFT_BUTTON);
  expect(sim.openQuestions(HUMAN_PLAYER).map((question) => question.question)).toEqual([GIFT_QUESTION]);
  const BOWS = 1;
  const men = (): number =>
    [...sim.world.query(components.Owner, components.Position)].filter(
      (entity) => sim.world.get(entity, components.Owner)?.player === HUMAN_PLAYER,
    ).length;
  const before = men();
  sim.enqueue(
    playerCommand(HUMAN_PLAYER, {
      kind: 'answerQuestion',
      player: HUMAN_PLAYER,
      question: GIFT_QUESTION,
      answer: BOWS,
    }),
  );
  sim.step();
  expect(sim.openQuestions(HUMAN_PLAYER)).toEqual([]);
  expect(men()).toBe(before + 1);
});
