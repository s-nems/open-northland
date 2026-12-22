import { expect, it } from 'vitest';
import { World } from '../../../../src/ecs/world.js';
import {
  bushClaimed,
  claimBush,
  releaseBushClaim,
} from '../../../../src/systems/settlers/targets/forage-claims.js';

it('a bush claim released since the last question leaves the held claims true to a fresh scan', () => {
  const world = new World();
  const [forager, bush] = [world.create(), world.create()];
  claimBush(world, forager, bush);
  expect(bushClaimed(world, bush)).toBe(true);

  releaseBushClaim(world, forager);

  expect(world.verifyCaches()).toEqual([]);
  expect(bushClaimed(world, bush)).toBe(false);
});
