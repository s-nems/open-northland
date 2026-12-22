import { expect, it } from 'vitest';
import type { AssembledMapWorld } from '../../../src/entries/map/boot.js';
import { type RelayedMapWorld, releaseRelayedWorld } from '../../../src/entries/relay/relayed-world.js';

it("frees a room's world as a local game's: its session, its renderer, then the Pixi app under it", () => {
  const freed: string[] = [];
  releaseRelayedWorld({
    app: { destroy: () => freed.push('app') },
    renderer: { dispose: () => freed.push('renderer') },
    hosted: { worker: { dispose: () => freed.push('session') } },
  } as unknown as AssembledMapWorld<RelayedMapWorld>);
  expect(freed).toEqual(['session', 'renderer', 'app']);
});
