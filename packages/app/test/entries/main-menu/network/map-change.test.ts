import { messages } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES, type SessionRules } from '@open-northland/lockstep';
import type { RoomSeatSetup, RoomSeatView, RoomSettings, RoomView } from '@open-northland/net-protocol';
import { afterEach, expect, it, vi } from 'vitest';
import * as creation from '../../../../src/entries/main-menu/network/creation.js';
import {
  MAP_PREPARATION_LIMIT_MS,
  roomMapChange,
} from '../../../../src/entries/main-menu/network/map-change.js';

const VIKING = 1;
const EGYPTIAN = 4;
const HOST_RULES: SessionRules = {
  ...NO_RULE_OVERRIDES,
  needs: false,
  peace: 60,
  basicYield: 3,
  oreYield: 5,
};
const SAVED_RULES: SessionRules = { ...NO_RULE_OVERRIDES, needs: true };

const setup = (player: number, color: number): RoomSeatSetup => ({
  player,
  mode: 'idle',
  claimable: true,
  offers: ['idle'],
  color,
  authoredTribe: VIKING,
});
const seated = (player: number, nick: string | null, tribe: number): RoomSeatView => ({
  ...setup(player, player),
  mode: nick === null ? 'idle' : 'human',
  tribe,
  nick,
  ready: false,
});
function room(extra: Partial<RoomView> = {}): RoomView {
  return {
    id: 'room1',
    creator: 'Astrid',
    mapRevision: 0,
    locked: false,
    state: 'lobby',
    settings: {
      name: 'Expedition',
      world: { kind: 'map', mapId: 'forest' },
      seed: 1,
      rules: HOST_RULES,
      speed: 1,
    },
    seats: [seated(0, 'Astrid', EGYPTIAN), seated(1, 'Bjorn', VIKING), seated(2, null, EGYPTIAN)],
    members: [],
    ...extra,
  };
}
const resumed = (view: RoomView): RoomView => ({
  ...view,
  settings: { ...view.settings, rules: SAVED_RULES, initialSave: { fingerprint: 'c'.repeat(64), tick: 9 } },
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A host's screen over `view`, whose maps all prepare with three seats. */
function host(view: RoomView = room()) {
  const state = { room: view as RoomView | null };
  const prepare = vi.spyOn(creation, 'prepareRoomGame').mockImplementation(async (game) => ({
    seats: [setup(0, 5), setup(1, 6), setup(2, 7)],
    initial: null,
    handle: {} as never,
    settings: (name, rules) => ({
      name,
      world: { kind: 'map', mapId: game.kind === 'map' ? game.mapId : 'saved' },
      seed: 2,
      rules,
      speed: 1,
    }),
  }));
  const send = vi.fn(
    (_game: unknown, _settings: RoomSettings, _seats: readonly RoomSeatSetup[]) => undefined,
  );
  const onBusy = vi.fn();
  const onFailed = vi.fn();
  const change = roomMapChange({
    params: new URLSearchParams(),
    hosted: () => state.room,
    takeRules: () => state.room?.settings.rules ?? null,
    send,
    onBusy,
    onFailed,
  });
  /** The relay's view after a change it took. */
  const shows = (next: RoomView): void => {
    state.room = next;
    change.observe(next);
  };
  return { state, prepare, send, onBusy, onFailed, change, shows };
}

it("carries the host's rules to the new map, but how rich its deposits are is the map's", async () => {
  const h = host();
  await h.change.to({ kind: 'map', mapId: 'valley' });
  expect(h.send.mock.calls[0]?.[1]).toMatchObject({
    name: 'Expedition',
    world: { mapId: 'valley' },
    rules: { ...HOST_RULES, basicYield: null, oreYield: null },
  });
});

it("brings the host's rules back after a saved game that played by its own", async () => {
  const h = host();
  await h.change.to({ kind: 'save', save: { kind: 'slot', id: 'raid' } });
  h.shows(resumed(room({ mapRevision: 1 })));
  await h.change.to({ kind: 'map', mapId: 'valley' });
  expect(h.send.mock.calls[1]?.[1].rules).toMatchObject({ needs: false, peace: 60 });
});

it('keeps the nation of a person who keeps the seat, and takes everything else of a seat from the map', async () => {
  const h = host();
  await h.change.to({ kind: 'map', mapId: 'valley' });
  const seats = h.send.mock.calls[0]?.[2];
  expect(seats).toEqual([{ ...setup(0, 5), tribe: EGYPTIAN }, setup(1, 6), setup(2, 7)]);
  // A saved game brings its own nations, and its seats say nothing of what a person would pick.
  h.shows(room({ mapRevision: 1 }));
  await h.change.to({ kind: 'save', save: { kind: 'slot', id: 'raid' } });
  expect(h.send.mock.calls[1]?.[2]).toEqual([setup(0, 5), setup(1, 6), setup(2, 7)]);
});

it('takes one change at a time, until the room shows it or the relay refuses it', async () => {
  const h = host();
  await h.change.to({ kind: 'map', mapId: 'valley' });
  await h.change.to({ kind: 'map', mapId: 'lake' });
  expect(h.send).toHaveBeenCalledOnce();
  h.change.observe(room());
  expect(h.onBusy).toHaveBeenCalledExactlyOnceWith(true);
  h.shows(room({ mapRevision: 1 }));
  expect(h.onBusy).toHaveBeenLastCalledWith(false);
  await h.change.to({ kind: 'map', mapId: 'lake' });
  expect(h.send).toHaveBeenCalledTimes(2);
  h.change.refused();
  expect(h.onBusy).toHaveBeenLastCalledWith(false);
});

it('leaves the room its map when the new one does not load, or loads after the room went on', async () => {
  const h = host();
  const broken = new Error('broken');
  h.prepare.mockRejectedValueOnce(broken);
  await h.change.to({ kind: 'map', mapId: 'valley' });
  expect(h.onFailed).toHaveBeenCalledExactlyOnceWith(broken);
  expect(h.onBusy).toHaveBeenLastCalledWith(false);

  for (const gone of [null, room({ state: 'running' })]) {
    h.shows(room());
    const slow = h.change.to({ kind: 'map', mapId: 'valley' });
    h.state.room = null;
    h.change.observe(gone);
    await slow;
    expect(h.onBusy).toHaveBeenLastCalledWith(false);
  }
  expect(h.send).not.toHaveBeenCalled();
  expect(h.onFailed).toHaveBeenCalledOnce();
});

it('gives a map that takes too long up, says so, and ignores it when it comes after all', async () => {
  vi.useFakeTimers();
  const h = host();
  const prepared = await creation.prepareRoomGame({ kind: 'map', mapId: 'valley' }, new URLSearchParams());
  let arrive: (game: typeof prepared) => void = () => undefined;
  h.prepare.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        arrive = resolve;
      }),
  );
  const slow = h.change.to({ kind: 'map', mapId: 'valley' });
  vi.advanceTimersByTime(MAP_PREPARATION_LIMIT_MS);
  expect(h.onBusy).toHaveBeenLastCalledWith(false);
  expect(h.onFailed).toHaveBeenCalledExactlyOnceWith(new Error(messages().network.mapTooSlow));
  arrive(prepared);
  await slow;
  expect(h.send).not.toHaveBeenCalled();
});
