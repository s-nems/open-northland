import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { RelayClient } from '@open-northland/net-client';
import {
  type ClientMessage,
  type LobbyCompatibility,
  PROTOCOL_VERSION,
  type RoomView,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';

function harness() {
  const sent: ClientMessage[] = [];
  const client = new RelayClient({
    token: 'token-0123456789abcdef',
    nick: 'Ania',
    world: { open: async () => null, restore: async () => null },
  });
  client.attach((message) => sent.push(message));
  return { client, sent };
}

const COMPATIBILITY: LobbyCompatibility = {
  content: 'a'.repeat(64),
  map: 'b'.repeat(64),
  client: 'test-client',
  version: 'dev',
  protocol: PROTOCOL_VERSION,
};
const ROOM: RoomView = {
  id: 'ab12',
  state: 'lobby',
  creator: 'Ania',
  mapRevision: 0,
  locked: false,
  settings: {
    name: 'Forest',
    world: { kind: 'map', mapId: 'forest' },
    seed: 7,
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
      compatibility: COMPATIBILITY,
      load: null,
      loading: null,
      roundTripMs: null,
      delayTicks: null,
      behindTicks: 0,
    },
  ],
};

const RANKED: NonNullable<RoomView['ranked']> = {
  phase: 'open',
  choice: { kind: 'random' },
  mapId: null,
  mapPool: ['forest'],
  nationPool: [1],
  vetoes: 0,
  endsInMs: null,
  earlyExitMs: null,
  players: [],
  stakes: null,
  setback: null,
};

describe('RelayClient lobby API', () => {
  it('sends lobby requests without optimistically changing the authoritative room', () => {
    const { client, sent } = harness();
    client.receive({ kind: 'room', room: ROOM });
    client.listRooms();
    client.setSeat(0, { color: 3 });
    client.setCompatibility(COMPATIBILITY, 0);
    client.setCompatibility(null, 0);
    const settings = { name: 'Other', seed: 8, rules: ROOM.settings.rules, speed: 2 };
    client.setSettings(settings);
    client.leaveRoom();
    expect(sent).toEqual([
      { kind: 'listRooms' },
      { kind: 'setSeat', player: 0, color: 3 },
      { kind: 'setCompatibility', compatibility: COMPATIBILITY, mapRevision: 0 },
      { kind: 'setCompatibility', compatibility: null, mapRevision: 0 },
      { kind: 'setSettings', settings },
      { kind: 'leaveRoom' },
    ]);
    expect(client.room).toEqual(ROOM);
    client.receive({ kind: 'left' });
    expect(client.room).toBeNull();
  });

  it('asks on a new connection for the nick the relay gave it, and in a ranked room for the one before', () => {
    const { client, sent } = harness();
    const askedFor = () => {
      client.hello();
      const last = sent.at(-1);
      return last?.kind === 'hello' ? last.nick : null;
    };
    expect(askedFor()).toBe('Ania');
    client.receive({ kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania2' });
    expect(askedFor()).toBe('Ania2');
    client.receive({ kind: 'room', room: ROOM });
    expect(askedFor()).toBe('Ania2');
    client.receive({ kind: 'left' });

    client.joinRoom('cd34', undefined, { ticket: 'ticket', nations: [1] });
    client.receive({ kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Account' });
    client.receive({ kind: 'room', room: { ...ROOM, id: 'cd34', ranked: RANKED } });
    expect(client.nick).toBe('Account');
    expect(askedFor()).toBe('Ania2');
    client.receive({ kind: 'left' });
    client.receive({ kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania' });
    expect(askedFor()).toBe('Ania');
  });
});
