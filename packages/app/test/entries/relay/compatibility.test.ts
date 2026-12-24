import { messages } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { type LobbyCompatibility, PROTOCOL_VERSION, type RoomView } from '@open-northland/net-protocol';
import { describe, expect, it, vi } from 'vitest';
import {
  compatibilityIssuesText,
  lobbyCompatibilityReporter,
} from '../../../src/entries/relay/compatibility.js';

const REPORT: LobbyCompatibility = {
  content: 'a'.repeat(64),
  map: 'b'.repeat(64),
  client: 'test',
  version: 'dev',
  protocol: PROTOCOL_VERSION,
};

function room(id: string, compatibility: LobbyCompatibility | null = null): RoomView {
  return {
    id,
    state: 'lobby',
    creator: 'Ania',
    mapRevision: 0,
    locked: false,
    settings: {
      name: id,
      world: { kind: 'map', mapId: id },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
    },
    seats: [
      {
        player: 0,
        mode: 'human',
        claimable: true,
        offers: ['idle', 'computer', 'absent'],
        color: 0,
        nick: 'Ania',
        ready: false,
      },
    ],
    members: [
      {
        nick: 'Ania',
        seat: 0,
        connected: true,
        compatibility,
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('lobby compatibility reporter', () => {
  it('resends a cached report after a lost send, and stops once the relay acknowledges it', async () => {
    const client = { nick: 'Ania', room: room('first'), setCompatibility: vi.fn() };
    const load = vi.fn(async () => REPORT);
    const reporter = lobbyCompatibilityReporter(client, vi.fn(), load);
    reporter.observe(client.room);
    await settle();
    expect(client.setCompatibility).toHaveBeenCalledTimes(1);
    reporter.observe(client.room);
    expect(client.setCompatibility).toHaveBeenCalledTimes(2);
    client.room = room('first', REPORT);
    reporter.observe(client.room);
    expect(client.setCompatibility).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

it('names the member and the file that differ, and another release by both versions', () => {
  const copy = messages().net;
  const text = compatibilityIssuesText([
    { nick: 'Ania', kind: 'client', reason: 'mismatch' },
    { nick: 'Bartek', kind: 'map', reason: 'missing' },
    { nick: 'Cezary', kind: 'version', reason: 'mismatch', version: '0.7.0', expected: '0.8.0' },
  ]);
  expect(text).toContain(copy.compatibilityKinds.client);
  expect(text).toContain('Ania');
  expect(text).toContain(copy.compatibilityKinds.map);
  expect(text).toContain('Cezary');
  expect(text).toContain('0.7.0');
  expect(text).toContain('0.8.0');
});
