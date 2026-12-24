import type { VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import type { RankedPhase, RankedRoomView, RoomSettings, RoomView } from '@open-northland/net-protocol';
import { expect, it, vi } from 'vitest';
import type { PreparedRoomGame } from '../../../../../src/entries/main-menu/network/creation.js';
import { rankedSetup } from '../../../../../src/entries/main-menu/network/ranked/setup.js';

const MAP = { mapId: 'island' } as VerifiedMapDocuments;
const SEATS = [{ player: 0 }] as unknown as PreparedRoomGame['seats'];
const OWN: RoomSettings = {
  name: 'Duel',
  world: { kind: 'map', mapId: 'island' },
  seed: 7,
  rules: { ...NO_RULE_OVERRIDES, peace: 60 },
  speed: 3,
};
/** What this browser would create a room of its own on the map with. */
const GAME = {
  seats: SEATS,
  settings: () => ({ ...OWN, seed: 1, speed: 1, mapOrigin: 'mod', mapVersion: { label: '2' } }),
} as unknown as PreparedRoomGame;

function room(phase: RankedPhase, mapRevision = 1): RoomView {
  const ranked = { phase, mapId: 'island' } as RankedRoomView;
  return { mapRevision, settings: OWN, ranked } as unknown as RoomView;
}
function player(prepare = vi.fn(async () => GAME)) {
  const client = { sendRankedSetup: vi.fn() };
  const onFailed = vi.fn();
  return { client, onFailed, prepare, setup: rankedSetup({ client, onFailed, prepare }) };
}
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

it('sends the settings of the room with only what the map adds, once and not before the draw was seen', async () => {
  const { setup, client, prepare } = player();
  setup.update(room('setup'), null, true);
  setup.update(room('setup'), MAP, true);
  await turn();
  expect(client.sendRankedSetup).not.toHaveBeenCalled();
  setup.update(room('setup'), MAP, false);
  setup.update(room('setup'), MAP, false);
  expect(client.sendRankedSetup).toHaveBeenCalledExactlyOnceWith({
    mapRevision: 1,
    settings: { ...OWN, mapOrigin: 'mod', mapVersion: { label: '2' } },
    seats: SEATS,
  });
  // Both browsers have to say the same, so what either was opened with stays out.
  expect(prepare).toHaveBeenCalledExactlyOnceWith(
    { kind: 'map', mapId: 'island' },
    new URLSearchParams(),
    MAP,
  );
});

it('sends it again in the next setup of the same map, which the relay forgot in between', async () => {
  const { setup, client } = player();
  setup.update(room('setup'), MAP, false);
  await turn();
  setup.update(room('open'), MAP, false);
  setup.update(room('setup'), MAP, false);
  await turn();
  expect(client.sendRankedSetup).toHaveBeenCalledTimes(2);
});

it('says why the map cannot be played here, unless the room went on without it', async () => {
  const refused = new Error('refused');
  const { setup, onFailed } = player(vi.fn(() => Promise.reject(refused)));
  setup.update(room('setup'), MAP, false);
  await turn();
  expect(onFailed).toHaveBeenCalledExactlyOnceWith(refused);
  setup.update(room('setup', 2), MAP, false);
  setup.update(null, null, false);
  await turn();
  expect(onFailed).toHaveBeenCalledOnce();
});
