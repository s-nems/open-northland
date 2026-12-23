import { type PersonalNamePool, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Female, NameIdentity, Position, Settler, setSettlerJob } from '../../../src/components/index.js';
import { fx } from '../../../src/core/fixed.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import { World } from '../../../src/ecs/world.js';
import { exportSaveGame, restoreSimulation, Simulation } from '../../../src/index.js';
import { spawnNewborn } from '../../../src/systems/spawn/newborn.js';
import { testContent } from '../../fixtures/content.js';

const pools: PersonalNamePool[] = [
  { id: 'test-male', tribe: 1, sex: 'male', names: ['Erik', 'Leif', 'Ulf', 'Ivar'] },
  { id: 'test-female', tribe: 1, sex: 'female', names: ['Astrid', 'Sigrid'] },
  { id: 'test-neutral', tribe: 5, sex: 'neutral', names: ['Ssarakh', 'Zessir'] },
];
function take(
  names: PersonalNames,
  world: World,
  tribe = 1,
  sex: 'male' | 'female' = 'male',
): string | undefined {
  const e = world.create();
  names.assign(world, e, tribe, sex);
  return world.tryGet(e, NameIdentity)?.name;
}
function content() {
  const source = testContent();
  return parseContentSet({ ...source, personalNames: pools.filter((pool) => pool.tribe === 1) });
}
function spawn(sim: Simulation, owner = 0): void {
  sim.enqueueSetup({ kind: 'spawnSettler', tribe: 1, jobType: 0, owner, x: 0, y: 0 });
  sim.step();
}

describe('personal name decks', () => {
  it('deals the full pool without replacement and repeats only after exhaustion', () => {
    const names = new PersonalNames(77, pools);
    const world = new World();
    const first = Array.from({ length: 4 }, () => take(names, world));
    expect(new Set(first).size).toBe(4);
    expect(Array.from({ length: 4 }, () => take(names, world))).toEqual(first);
  });
  it('has independent sex and tribe decks, a neutral creature deck and no foreign fallback', () => {
    const names = new PersonalNames(8, pools);
    const world = new World();
    expect(pools[1]?.names).toContain(take(names, world, 1, 'female'));
    const a = take(names, world, 5, 'female');
    const b = take(names, world, 5, 'male');
    expect(a).not.toBe(b);
    expect(take(names, world, 99)).toBeUndefined();
  });
  it('preserves identity through a job change and continues the deck after save/load and deaths', () => {
    const sim = new Simulation({ seed: 13, content: content() });
    spawn(sim);
    const e = [...sim.world.query(NameIdentity)][0];
    if (e === undefined) throw new Error('missing person');
    const before = sim.world.get(e, NameIdentity);
    setSettlerJob(sim.world, e, 1);
    expect(sim.world.get(e, NameIdentity)).toEqual(before);
    sim.world.destroy(e);
    const restored = restoreSimulation(exportSaveGame(sim), { content: sim.content });
    spawn(sim);
    spawn(restored);
    expect(restored.hashState()).toBe(sim.hashState());
    expect(exportSaveGame(restored)).toEqual(exportSaveGame(sim));
    expect(
      [...sim.world.query(NameIdentity)].map((id) => sim.world.get(id, NameIdentity).name),
    ).not.toContain(before.name);
  });
  it('names a newborn from its tribe and ordered sex, independently of its parent name', () => {
    const sim = new Simulation({ seed: 14, content: content() });
    spawn(sim);
    const mother = [...sim.world.query(Settler)][0];
    if (mother === undefined) throw new Error('missing parent');
    sim.world.add(mother, Female, { female: true });
    sim.world.mut(mother, Position).x = fx.fromInt(1);
    const baby = spawnNewborn(
      sim.world,
      sim.content,
      mother,
      sim.world.create(),
      'female',
      sim.names,
      sim.tick,
    );
    expect(pools[1]?.names).toContain(sim.world.get(baby, NameIdentity).name);
  });
});
