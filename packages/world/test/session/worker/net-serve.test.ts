import { TICKS_PER_SECOND } from '@open-northland/net-protocol';
import { LAG_BEHIND_MS } from '@open-northland/net-server';
import { expect, it } from 'vitest';
import { trailsRoom } from '../../../src/session/worker/net-serve.js';

it("counts a client as catching up the room's past beyond the relay's lag at the requested speed", () => {
  const speed = 3;
  const lagTicks = (LAG_BEHIND_MS / 1000) * TICKS_PER_SECOND * speed;
  expect(trailsRoom({ behindTicks: lagTicks, speed })).toBe(false);
  expect(trailsRoom({ behindTicks: lagTicks + 1, speed })).toBe(true);
});
