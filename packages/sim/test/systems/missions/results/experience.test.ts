import { FIGHT_EXPERIENCE_FULL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Settler, SettlerProgress } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { FIGHT_EXPERIENCE_TYPE, fightUnitsOfPoints } from '../../../../src/systems/progression/experience.js';
import { testContent } from '../../../fixtures/content.js';
import { enableMissions, firingMission, SOLDIER, scriptedSim, spawn } from '../support.js';

const GROUP = 61;
const OWNER = 0;
/** The fixture's hero profession, which spawns its unarmed hero. */
const HERO = 42;
/** One tick places the fixture. */
const SETUP_TICKS = 1;

/** A soldier and a hero in the group and a soldier outside it, in that order; then the
 *  script, whose one rule sets the group's fight experience to each of `points` in turn. */
function fired(points: readonly number[]): () => (number | null)[] {
  const results = points.map((fightPoints) => ({
    opcode: 'SetHumansFightExperience' as const,
    humanId: GROUP,
    fightPoints,
  }));
  const sim = scriptedSim([firingMission(results)], testContent());
  for (const job of [SOLDIER, HERO]) spawn(sim, { player: OWNER, job, missionId: GROUP });
  spawn(sim, { player: OWNER, job: SOLDIER });
  sim.run(SETUP_TICKS);
  const people: Entity[] = [...sim.world.query(Settler)].sort((a, b) => a - b);
  enableMissions(sim);
  sim.step();
  return () =>
    people.map(
      (e) => sim.world.get(e, SettlerProgress).experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? null,
    );
}

describe('setting fight experience', () => {
  it("makes the group's living members veterans, and nobody else", () => {
    const fight = fired([FIGHT_EXPERIENCE_FULL]);
    // The hero keeps his own and the outsider is untouched.
    expect(fight()).toEqual([fightUnitsOfPoints(FIGHT_EXPERIENCE_FULL), null, null]);
  });

  it('takes it away at zero, leaving no bucket behind', () => {
    const fight = fired([FIGHT_EXPERIENCE_FULL, 0]);
    expect(fight()).toEqual([null, null, null]);
  });

  it("counts points past a veteran's as a veteran's, and below none as none", () => {
    expect(fired([FIGHT_EXPERIENCE_FULL + 1])()).toEqual([
      fightUnitsOfPoints(FIGHT_EXPERIENCE_FULL),
      null,
      null,
    ]);
    expect(fired([FIGHT_EXPERIENCE_FULL, -1])()).toEqual([null, null, null]);
  });
});
