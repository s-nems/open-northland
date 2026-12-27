import { describe, expect, it } from 'vitest';
import { AnimalForm, Owner, Position, ScriptedLook, Settler } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { nodeOfPosition } from '../../../../src/nav/halfcell.js';
import type {
  MissionDefinition,
  MissionGoalOp,
  MissionResultOp,
} from '../../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { missionSim, PASS_TICKS, POINT, SOLDIER, spawn, WOLF } from '../support.js';

const OWNER = 0;
const OTHER = 1;
const GROUP = 61;
/** Dies when the condition under test holds. */
const CANARY = 99;
const MONSTER_SPECIES = 1;
const FAR = { hx: 36, hy: 20 };

const wolf: MissionResultOp = { opcode: 'TurnHumansIntoAnimals', humanId: GROUP, tribe: WOLF };
const FORMS: readonly (readonly [string, MissionResultOp])[] = [
  ['animal', wolf],
  ['monster', { ...wolf, tribe: MONSTER_SPECIES, monster: true }],
];

const rule = (goals: MissionGoalOp[], results: MissionResultOp[]): MissionDefinition => ({
  successfullIf: SUCCESSFUL_IF.all,
  active: true,
  visible: false,
  goals,
  results,
});
const kill = (humanId: number): MissionResultOp => ({
  opcode: 'KillHumans',
  humanId,
  point: POINT,
  range: 0,
  wholeMap: true,
});

/** A soldier of the group turned at the load pass, then `goals` and `results` judged on the next one. */
function turned(turn: MissionResultOp, goals: MissionGoalOp[], results: MissionResultOp[]) {
  const sim = missionSim([
    rule([{ opcode: 'TimeGone', seconds: 1 }], [turn]),
    rule([{ opcode: 'TimeGone', seconds: 4 }, ...goals], results),
  ]);
  spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP, at: POINT });
  spawn(sim, { player: OWNER, job: SOLDIER, missionId: CANARY, at: { hx: 40, hy: 40 } });
  spawn(sim, { player: OTHER, job: SOLDIER, at: { hx: 6, hy: 40 } });
  sim.run(1);
  const [member, canary] = [...sim.world.query(Settler)].sort((a, b) => a - b) as [Entity, Entity];
  sim.run(3 * PASS_TICKS);
  return { sim, member, canary };
}

describe.each(FORMS)('a person in %s form', (_name, turn) => {
  it.each<MissionGoalOp>([
    { opcode: 'FindPosByHumans', humanId: GROUP, point: POINT, range: 4 },
    { opcode: 'FindPosByPlayersMapMoveable', player: OWNER, point: POINT, range: 4 },
  ])('is found at a place by $opcode', (goal) => {
    const { sim, canary } = turned(turn, [goal], [kill(CANARY)]);
    expect(sim.world.isAlive(canary)).toBe(false);
  });

  it('is killed, removed, sent and handed over with his group', () => {
    const killed = turned(turn, [], [kill(GROUP)]);
    expect(killed.sim.world.isAlive(killed.member)).toBe(false);

    const removed = turned(turn, [], [{ opcode: 'RemoveHumans', humanId: GROUP }]);
    expect(removed.sim.world.isAlive(removed.member)).toBe(false);

    const sent = turned(turn, [], [{ opcode: 'SendHuman', humanId: GROUP, point: FAR }]);
    const at = sent.sim.world.get(sent.member, Position);
    expect(nodeOfPosition(at.x, at.y).hx).toBeGreaterThan(POINT.hx);

    const handed = turned(turn, [], [{ opcode: 'ChangeHumanPlayerId', humanId: GROUP, player: OTHER }]);
    expect(handed.sim.world.get(handed.member, Owner).player).toBe(OTHER);
    expect(handed.sim.world.has(handed.member, AnimalForm)).toBe(true);
  });

  it('is out of reach of a line for animals of the same number, and of clothes', () => {
    const { sim, member } = turned(
      turn,
      [],
      [
        { opcode: 'RemoveAnimals', objectId: GROUP },
        { opcode: 'DressHumans', humanId: GROUP, palettes: ['test'] },
      ],
    );
    expect(sim.world.isAlive(member)).toBe(true);
    expect(sim.world.has(member, ScriptedLook)).toBe(false);
  });
});
