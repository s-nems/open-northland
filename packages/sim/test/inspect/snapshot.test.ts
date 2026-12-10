import { describe, expect, it } from 'vitest';
import { Position } from '../../src/components/index.js';
import { fx, Simulation, takeSnapshot } from '../../src/index.js';
import { testContent } from '../fixtures/content.js';

describe('takeSnapshot', () => {
  it('holds only the entities `admit` admits, as the whole snapshot holds them', () => {
    const sim = new Simulation({ seed: 7, content: testContent() });
    const ids = [1, 2, 3, 4].map((x) => {
      const id = sim.world.create();
      sim.world.add(id, Position, { x: fx.fromInt(x), y: fx.fromInt(0) });
      return id;
    });
    const whole = takeSnapshot(sim.world, sim.tick, []);
    const odd = new Set<number>(ids.filter((_, at) => at % 2 === 0));
    const admitted = takeSnapshot(sim.world, sim.tick, [], (id) => odd.has(id));

    expect(admitted.entities).toEqual(whole.entities.filter((entity) => odd.has(entity.id)));
  });
});
