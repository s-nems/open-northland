// @vitest-environment jsdom
import type { ClockState } from '@open-northland/net-client';
import type { RoomView } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import { createStartWait } from '../../../src/entries/relay/start-wait.js';

it('keeps the roster visible for an observer still loading after the players start', async () => {
  const clock: ClockState = { kind: 'clock', tick: 1, speed: 1, paused: false, by: null, governed: null };
  const client = { nick: 'Observer', room: null, clockState: null as ClockState | null, waitingFor: [] };
  const wait = createStartWait(client);
  try {
    wait.progress(40);
    client.clockState = clock;
    wait.observe(clock);
    expect(document.querySelector('.boot-roster')).not.toBeNull();
    expect(wait.pending).toBe(true);
    await wait.untilStart(() => true);
    expect(document.querySelector('.boot-roster')).toBeNull();
    expect(wait.pending).toBe(false);
  } finally {
    wait.end();
  }
});

it('uncovers the world as soon as a room counts down to its start', async () => {
  const client = { nick: 'Ania', room: null, clockState: null, waitingFor: [] };
  let counting = false;
  const wait = createStartWait(client, undefined, () => counting);
  const started = wait.untilStart(() => true);
  expect(wait.pending).toBe(true);
  counting = true;
  wait.observe({ kind: 'countdown', ms: 5000, cause: 'start' });
  await started;
  expect(wait.pending).toBe(false);
});

it('reads this client as reconnecting on the roster while its link is down', () => {
  const room = {
    members: [{ nick: 'Ania', seat: 0, connected: true, loading: 30 }],
    seats: [],
  } as unknown as RoomView;
  const client = { nick: 'Ania', room, clockState: null as ClockState | null, waitingFor: [] };
  const wait = createStartWait(client);
  const state = () => document.querySelector('.boot-roster__row')?.getAttribute('data-state');
  try {
    wait.link('reconnecting');
    expect(state()).toBe('reconnecting');
    wait.link('ok');
    expect(state()).toBe('loading');
  } finally {
    wait.end();
  }
});
