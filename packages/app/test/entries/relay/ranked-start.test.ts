// @vitest-environment jsdom
import type { RankedSession } from '@open-northland/net-client';
import type { ServerMessage, WaitedMember } from '@open-northland/net-protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRankedStart } from '../../../src/entries/relay/ranked-start.js';
import type { StartCardContent } from '../../../src/hud/dom/ranked/start-card.js';
import { rankedSession } from '../../hud/ranked/session.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const HEARD: ServerMessage = { kind: 'countdown', ms: 5000, cause: 'start' };

function opening() {
  const client: { room: null; ranked: RankedSession; waitingFor: readonly WaitedMember[] } = {
    room: null,
    ranked: rankedSession(),
    waitingFor: [],
  };
  const time = { at: 0 };
  let shown: StartCardContent | null = null;
  const card = {
    show(content: StartCardContent | null) {
      shown = content;
    },
    dispose: vi.fn(),
  };
  const start = createRankedStart(client, 'Wyspa', () => time.at, card);
  const pass = (ms: number) => {
    time.at += ms;
    vi.advanceTimersByTime(ms);
  };
  return { client, start, pass, card: (): StartCardContent | null => shown };
}

it('stands from the loading through the countdown, and goes as the clock runs', () => {
  const { client, start, pass, card } = opening();
  start.roster.update([
    { nick: 'Bjorn', color: 'red', self: false, observer: false, state: 'loading', progress: 40 },
  ]);
  expect(card()).toMatchObject({
    seconds: null,
    players: [{ nick: 'Ania' }, { nick: 'Bjorn', status: '40%' }],
  });
  // The world stands: the loading is over before the relay's countdown reaches this client.
  client.ranked = rankedSession({ countdown: { cause: 'start', endsAt: 5000 } });
  start.observe(HEARD);
  start.roster.dispose();
  expect(card()).toMatchObject({ seconds: 5, players: [{ status: null }, { status: null }] });
  pass(2000);
  expect(card()?.seconds).toBe(3);
  pass(3000);
  expect(card()).toBeNull();
});

it('waits with the player when the other one breaks the countdown, and counts on after', () => {
  const { client, start, card } = opening();
  start.roster.dispose();
  client.ranked = rankedSession({ countdownOwed: 'start' });
  client.waitingFor = [{ nick: 'Bjorn', reason: 'gone', voteAfterMs: 0 }];
  start.observe(HEARD);
  expect(card()).toMatchObject({ seconds: null, players: [{ status: null }, { nick: 'Bjorn' }] });
  expect(card()?.players[1]?.status).not.toBeNull();
  client.ranked = rankedSession({ countdownOwed: 'start', countdown: { cause: 'start', endsAt: 5000 } });
  client.waitingFor = [];
  start.observe(HEARD);
  expect(card()?.seconds).toBe(5);
});
