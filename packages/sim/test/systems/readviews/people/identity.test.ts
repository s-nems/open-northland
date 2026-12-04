import { describe, expect, it } from 'vitest';
import { World } from '../../../../src/ecs/world.js';
import {
  playedIdentity,
  playedJobOf,
  settlerIdentity,
  trySettlerIdentity,
} from '../../../../src/systems/readviews/index.js';
import { testContent } from '../../../fixtures/content.js';
import { personOf } from './support.js';

const SMITH = 13;

describe('settler identity', () => {
  it("is the settler's tribe and played job, read without minting a value", () => {
    const content = testContent();
    const world = new World();
    const smith = personOf(world, SMITH);
    const identity = settlerIdentity(world, content, smith);
    expect({ tribe: identity.tribe, jobType: identity.jobType }).toEqual(playedIdentity(1, SMITH));
    expect(settlerIdentity(world, content, smith)).toBe(identity);
    expect(playedJobOf(world, content, smith)).toBe(SMITH);
    expect(trySettlerIdentity(world, content, world.create())).toBeUndefined();
  });
});
