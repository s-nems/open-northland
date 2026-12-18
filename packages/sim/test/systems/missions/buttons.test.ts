import type { MissionButton } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { missionCounters } from '../../../src/components/index.js';
import { TICKS_PER_SECOND } from '../../../src/core/loop.js';
import { playerCommand, Simulation } from '../../../src/index.js';
import type { MissionDefinition, MissionResultOp } from '../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { placing } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import {
  enableMissions,
  failedResultsNow,
  HEADQUARTERS,
  LOAD_PASS,
  MAP_NODES,
  PASS_TICKS,
  POINT,
  roundTrip,
  VIKING,
} from './support.js';

const OWNER = 0;
const RIVAL = 1;
/** A seat no counting rule waits for. */
const BYSTANDER = 2;
const EVERY_SEAT = 20;
const BUTTON = 0;
const CAPTION = 40;
const REASON = 41;
const COOLDOWN_SECONDS = 5;
const WOOD = 1;
const PRICE = 4;
/** The counter each seat's press adds to, by seat. */
const PRESSES = { [OWNER]: 0, [RIVAL]: 1 } as const;
/** A counter a clock rule adds to on every pass it is judged. */
const BEATS = 2;

const button = (over: Partial<MissionButton> = {}): MissionButton => ({
  stringId: CAPTION,
  icon: 'sword',
  pinned: false,
  once: false,
  cooldownSeconds: 0,
  ...over,
});

const rule = (
  goals: MissionDefinition['goals'],
  results: readonly MissionResultOp[],
  active = true,
): MissionDefinition => ({ successfullIf: SUCCESSFUL_IF.all, active, visible: false, goals, results });

/** A repeating rule that counts `player`'s presses of the button. */
const counting = (index: number, player: keyof typeof PRESSES): MissionDefinition =>
  rule(
    [{ opcode: 'ButtonPressed', button: BUTTON, player }],
    [
      { opcode: 'AddToCounter', counter: PRESSES[player], amount: 1 },
      { opcode: 'ActivateMission', missionIndex: index },
    ],
  );

function buttonSim(
  opening: readonly MissionResultOp[],
  definition: MissionButton = button(),
  more: readonly MissionDefinition[] = [],
): Simulation {
  const sim = new Simulation({
    seed: 1,
    content: testContent(),
    map: grassNodeMap(MAP_NODES, MAP_NODES),
    missions: {
      missions: [rule([], opening), counting(1, OWNER), counting(2, RIVAL), ...more],
      counters: [0, 0, 0],
      buttons: [definition],
    },
  });
  enableMissions(sim);
  sim.run(LOAD_PASS);
  return sim;
}

function press(sim: Simulation, player: number, as = player): void {
  sim.enqueue(playerCommand(as, { kind: 'pressButton', player, button: BUTTON }));
  sim.step();
}

const counted = (sim: Simulation, player: keyof typeof PRESSES): number =>
  missionCounters(sim.world)[PRESSES[player]] ?? 0;

describe('a button of the map', () => {
  it('fires the rule of the seat that pressed it on the tick of the press, each press once', () => {
    const sim = buttonSim([{ opcode: 'ShowButton', button: BUTTON, player: EVERY_SEAT }]);
    press(sim, OWNER);
    expect(sim.tick % PASS_TICKS).not.toBe(0);
    expect([counted(sim, OWNER), counted(sim, RIVAL)]).toEqual([1, 0]);
    press(sim, RIVAL);
    press(sim, OWNER);
    expect([counted(sim, OWNER), counted(sim, RIVAL)]).toEqual([2, 1]);
    // No press stays held for the clock's passes to find.
    sim.run(2 * PASS_TICKS);
    expect([counted(sim, OWNER), counted(sim, RIVAL)]).toEqual([2, 1]);
  });

  it('judges no other rule off its beat', () => {
    const beat = rule(
      [],
      [
        { opcode: 'AddToCounter', counter: BEATS, amount: 1 },
        { opcode: 'ActivateMission', missionIndex: 3 },
      ],
    );
    const sim = buttonSim([{ opcode: 'ShowButton', button: BUTTON, player: OWNER }], button(), [beat]);
    const before = missionCounters(sim.world)[BEATS];
    press(sim, OWNER);
    expect(missionCounters(sim.world)[BEATS]).toBe(before);
  });

  it('fires every rule that waits for the press, though an earlier one shows a page', () => {
    const page = rule(
      [{ opcode: 'ButtonPressed', button: BUTTON, player: OWNER }],
      [{ opcode: 'PlayCutscene', cutscene: 1, replay: false }],
    );
    const after = rule(
      [{ opcode: 'ButtonPressed', button: BUTTON, player: OWNER }],
      [{ opcode: 'AddToCounter', counter: BEATS, amount: 1 }],
    );
    const sim = buttonSim([{ opcode: 'ShowButton', button: BUTTON, player: OWNER }], button(), [page, after]);
    press(sim, OWNER);
    expect(missionCounters(sim.world)[BEATS]).toBe(1);
  });

  it('takes no press of a seat it is hidden from or locked for, nor one sent for another seat', () => {
    const sim = buttonSim([
      { opcode: 'ShowButton', button: BUTTON, player: OWNER },
      { opcode: 'LockButton', button: BUTTON, player: RIVAL, stringId: REASON },
    ]);
    press(sim, RIVAL);
    press(sim, OWNER, RIVAL);
    expect([counted(sim, OWNER), counted(sim, RIVAL)]).toEqual([0, 0]);
    // The lock alone shows the rival nothing.
    expect(sim.shownButtons(RIVAL)).toEqual([]);
    expect(sim.shownButtons(OWNER)).toMatchObject([{ button: BUTTON, locked: false, lockStringId: null }]);
  });

  it('keeps its lock apart from whether a seat holds it: showing leaves it locked until a rule unlocks', () => {
    const counterIs = (value: number): MissionDefinition['goals'] => [
      { opcode: 'CounterIs', counter: BEATS, comparison: 'atLeast', value },
    ];
    const sim = buttonSim(
      [
        { opcode: 'LockButton', button: BUTTON, player: OWNER, stringId: REASON },
        { opcode: 'ShowButton', button: BUTTON, player: OWNER },
      ],
      button(),
      [
        // Judged before the beat is counted, so it unlocks on the pass after the load's.
        rule(counterIs(1), [{ opcode: 'UnlockButton', button: BUTTON, player: OWNER }]),
        rule([], [{ opcode: 'AddToCounter', counter: BEATS, amount: 1 }]),
      ],
    );
    expect(sim.shownButtons(OWNER)).toMatchObject([{ button: BUTTON, locked: true, lockStringId: REASON }]);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(0);
    sim.run(PASS_TICKS);
    expect(sim.shownButtons(OWNER)).toMatchObject([{ button: BUTTON, locked: false, lockStringId: null }]);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(1);
  });

  it('spends neither a once-only button nor its wait on a press no rule answered', () => {
    const sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          rule([], [{ opcode: 'ShowButton', button: BUTTON, player: OWNER }]),
          // The press is answered only once the counter stands at one, which nothing here makes it.
          rule(
            [
              { opcode: 'ButtonPressed', button: BUTTON, player: OWNER },
              { opcode: 'CounterIs', counter: 0, comparison: 'atLeast', value: 1 },
            ],
            [],
          ),
        ],
        counters: [0],
        buttons: [button({ once: true, cooldownSeconds: COOLDOWN_SECONDS })],
      },
    });
    enableMissions(sim);
    sim.run(LOAD_PASS);
    press(sim, OWNER);
    expect(sim.shownButtons(OWNER)).toMatchObject([{ button: BUTTON, readyTick: 0 }]);
  });

  it('leaves the seat that pressed a once-only button until a rule shows it again', () => {
    const sim = buttonSim(
      [{ opcode: 'ShowButton', button: BUTTON, player: EVERY_SEAT }],
      button({ once: true }),
    );
    press(sim, OWNER);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(1);
    expect(sim.shownButtons(OWNER)).toEqual([]);
    expect(sim.shownButtons(RIVAL)).toHaveLength(1);
  });

  it('waits out its seconds after a press, for the pressing seat alone and across a save', () => {
    let sim = buttonSim(
      [{ opcode: 'ShowButton', button: BUTTON, player: EVERY_SEAT }],
      button({ cooldownSeconds: COOLDOWN_SECONDS }),
    );
    press(sim, OWNER);
    const readyTick = sim.tick + COOLDOWN_SECONDS * TICKS_PER_SECOND;
    expect(sim.shownButtons(OWNER)[0]?.readyTick).toBe(readyTick);
    sim = roundTrip(sim);
    press(sim, OWNER);
    press(sim, RIVAL);
    expect([counted(sim, OWNER), counted(sim, RIVAL)]).toEqual([1, 1]);
    sim.run(readyTick - sim.tick - 1);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(2);
  });

  it('is held shown by every seat with no rule where it is shown from the start, until a rule hides it', () => {
    const hiding = rule(
      [{ opcode: 'CounterIs', counter: PRESSES[OWNER], comparison: 'atLeast', value: 1 }],
      [{ opcode: 'HideButton', button: BUTTON, player: OWNER }],
    );
    const sim = buttonSim([], button({ shownAtStart: true, once: true }), [hiding]);
    expect(sim.shownButtons(OWNER).map((shown) => shown.button)).toEqual([BUTTON]);
    expect(sim.shownButtons(RIVAL).map((shown) => shown.button)).toEqual([BUTTON]);
    press(sim, OWNER);
    sim.run(1);
    expect(counted(sim, OWNER)).toBe(1);
    expect(sim.shownButtons(OWNER)).toEqual([]);
    expect(sim.shownButtons(RIVAL).map((shown) => shown.button)).toEqual([BUTTON]);
    sim.run(PASS_TICKS);
    expect(roundTrip(sim).shownButtons(OWNER)).toEqual([]);
  });

  it('takes its cost from the seat that pressed once a rule answered, and no press the stock cannot pay', () => {
    const sim = buttonSim(
      [{ opcode: 'ShowButton', button: BUTTON, player: EVERY_SEAT }],
      button({ cost: [{ good: WOOD, amount: PRICE }] }),
    );
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(0);
    expect(sim.shownButtons(OWNER)).toMatchObject([
      { cost: [{ good: WOOD, amount: PRICE, onHand: 0 }], payable: false },
    ]);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      force: true,
      owner: OWNER,
      initialGoods: [{ good: WOOD, amount: 2 * PRICE + 1 }],
    });
    sim.step();
    expect(sim.shownButtons(OWNER)).toMatchObject([{ cost: [{ onHand: 2 * PRICE + 1 }], payable: true }]);
    // Each press of a button that stays is answered and paid for.
    press(sim, OWNER);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(2);
    expect(sim.shownButtons(OWNER)).toMatchObject([{ cost: [{ onHand: 1 }], payable: false }]);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(2);
  });

  it('leaves the world as it was after a press no rule answered', () => {
    const spent = button({ shownAtStart: true, once: true, cooldownSeconds: COOLDOWN_SECONDS });
    const sim = buttonSim([], spent);
    const twin = buttonSim([], spent);
    press(sim, BYSTANDER);
    twin.step();
    expect(sim.hashState()).toBe(twin.hashState());
    // A rule that waits for the press and asks for more leaves the button as the seat held it.
    const refusing = rule(
      [{ opcode: 'ButtonPressed', button: BUTTON, player: BYSTANDER }, { opcode: 'False' }],
      [],
    );
    const refused = buttonSim([], spent, [refusing]);
    press(refused, BYSTANDER);
    expect(refused.shownButtons(BYSTANDER)).toMatchObject([{ button: BUTTON, readyTick: 0 }]);
  });

  it('counts a stock two goods of its cost share once', () => {
    const sim = buttonSim(
      [{ opcode: 'ShowButton', button: BUTTON, player: EVERY_SEAT }],
      button({
        cost: [
          { good: WOOD, amount: PRICE },
          { good: WOOD, amount: PRICE },
        ],
      }),
    );
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      force: true,
      owner: OWNER,
      initialGoods: [{ good: WOOD, amount: PRICE }],
    });
    sim.step();
    expect(sim.shownButtons(OWNER)[0]?.payable).toBe(false);
    press(sim, OWNER);
    expect(counted(sim, OWNER)).toBe(0);
  });

  it('reports a line that names a button the script lacks', () => {
    const sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: { missions: [rule([], [{ opcode: 'HideButton', button: 3, player: OWNER }])] },
    });
    enableMissions(sim);
    sim.run(LOAD_PASS);
    expect(failedResultsNow(sim)).toEqual(['HideButton']);
  });
});
