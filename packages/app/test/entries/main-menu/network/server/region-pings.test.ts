// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  type MeasuredRegions,
  measuredRegions,
} from '../../../../../src/entries/main-menu/network/server/region-pings.js';
import { RELAY_REGIONS } from '../../../../../src/entries/main-menu/network/server/regions.js';

const HALF_MINUTE_MS = 30_000;
const PATIENCE_MS = 1000;
const HOME = { id: 'eu', url: 'wss://one.test' };
const FAR = { id: 'ap', url: 'wss://one.test/ap' };

/** Relays whose answers the test gives by hand. */
function relays() {
  const waiting = new Map<string, (ms: number | null) => void>();
  const asked: string[] = [];
  const ping = (url: string) =>
    new Promise<number | null>((resolve) => {
      asked.push(url);
      waiting.set(url, resolve);
    });
  const answer = async (url: string, ms: number | null): Promise<void> => {
    waiting.get(url)?.(ms);
    waiting.delete(url);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { ping, asked, answer };
}

let regions: MeasuredRegions | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  regions?.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Whether `promise` has settled by now. */
async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

it('asks the regions the build knows until the accounts server names its own, and those alone from then on', async () => {
  const { ping, asked, answer } = relays();
  regions = measuredRegions(ping);
  regions.show(true);
  const known = RELAY_REGIONS.map(({ url }) => url);
  expect(asked).toEqual(known);
  for (const url of known) await answer(url, 5);
  regions.take([HOME, FAR]);
  expect(regions.regions).toEqual([HOME, FAR]);
  expect(regions.fastest()).toBeUndefined();
  await answer(HOME.url, 90);
  await answer(FAR.url, 40);
  await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
  expect(asked.slice(known.length)).toEqual([HOME.url, FAR.url, HOME.url, FAR.url]);
});

it('goes on with the regions the build knows where the accounts server names none', () => {
  regions = measuredRegions(relays().ping);
  regions.take([]);
  expect(regions.regions).toEqual(RELAY_REGIONS);
});

it('tells every change: the first answer, a region that fell silent, and which is the fastest', async () => {
  const { ping, answer } = relays();
  regions = measuredRegions(ping);
  regions.take([HOME, FAR]);
  const heard = vi.fn();
  const stop = regions.subscribe(heard);
  regions.show(true);
  expect(regions.of(HOME.url)).toBeUndefined();
  await answer(HOME.url, 90);
  // However the address is spelled.
  expect(regions.of('WSS://One.test/')).toBe(90);
  await answer(FAR.url, 40);
  expect(regions.fastest()).toEqual(FAR);
  expect(regions.fastest([FAR.url])).toEqual(HOME);
  expect(heard).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
  await answer(HOME.url, 90);
  expect(heard).toHaveBeenCalledTimes(2);
  await answer(FAR.url, null);
  expect(heard).toHaveBeenCalledTimes(3);
  expect([regions.of(FAR.url), regions.fastest()]).toEqual([null, HOME]);
  stop();
  await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
  await answer(FAR.url, 40);
  expect(heard).toHaveBeenCalledTimes(3);
});

it('measures while the regions are on the screen of a visible page, twice a minute at most', async () => {
  const { ping, asked, answer } = relays();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const turn = (state: DocumentVisibilityState): void => {
    visibility.mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const answerAll = async (): Promise<void> => {
    await answer(HOME.url, 90);
    await answer(FAR.url, 40);
  };
  regions = measuredRegions(ping);
  regions.take([HOME, FAR]);
  await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
  expect(asked).toHaveLength(0);
  regions.show(true);
  await answerAll();
  // Into a room and out of it again.
  regions.show(false);
  regions.show(true);
  expect(asked).toHaveLength(2);
  turn('hidden');
  await vi.advanceTimersByTimeAsync(2 * HALF_MINUTE_MS);
  expect(asked).toHaveLength(2);
  turn('visible');
  expect(asked).toHaveLength(4);
  await answerAll();
  regions.show(false);
  await vi.advanceTimersByTimeAsync(2 * HALF_MINUTE_MS);
  expect(asked).toHaveLength(4);
});

it('waits for the list and all of its regions, but after a while for no more than one answer', async () => {
  const { ping, answer } = relays();
  regions = measuredRegions(ping);
  const all = regions.measured(PATIENCE_MS);
  for (const { url } of RELAY_REGIONS) await answer(url, 10);
  expect(await settled(all)).toBe(false);
  regions.take([HOME, FAR]);
  await answer(FAR.url, 40);
  expect(await settled(all)).toBe(false);
  await answer(HOME.url, 20);
  expect(await settled(all)).toBe(true);
});

it('takes one answer once the patience is over, and gives up when every region failed', async () => {
  const some = relays();
  regions = measuredRegions(some.ping);
  regions.take([HOME, FAR]);
  const one = regions.measured(PATIENCE_MS);
  await vi.advanceTimersByTimeAsync(PATIENCE_MS);
  await some.answer(HOME.url, null);
  expect(await settled(one)).toBe(false);
  await some.answer(FAR.url, 300);
  expect(await settled(one)).toBe(true);
  regions.dispose();

  const none = relays();
  regions = measuredRegions(none.ping);
  const failed = regions.measured(PATIENCE_MS);
  for (const { url } of RELAY_REGIONS) await none.answer(url, null);
  expect(await settled(failed)).toBe(false);
  // Without a word from the accounts server too.
  await vi.advanceTimersByTimeAsync(PATIENCE_MS);
  expect(await settled(failed)).toBe(true);
});

it('asks the silent ones again for whoever waits, no longer than their patience', async () => {
  const { ping, asked, answer } = relays();
  regions = measuredRegions(ping);
  regions.take([HOME, FAR]);
  regions.show(true);
  await answer(HOME.url, 300);
  await answer(FAR.url, null);
  const back = regions.measured(PATIENCE_MS);
  expect(asked).toEqual([HOME.url, FAR.url, FAR.url]);
  expect(await settled(back)).toBe(false);
  await answer(FAR.url, 40);
  expect(await settled(back)).toBe(true);
  expect(regions.fastest()).toEqual(FAR);

  await vi.advanceTimersByTimeAsync(HALF_MINUTE_MS);
  await answer(HOME.url, 300);
  await answer(FAR.url, null);
  // Still silent, which is an answer too.
  const still = regions.measured(PATIENCE_MS);
  await answer(FAR.url, null);
  expect(await settled(still)).toBe(true);
  const slow = regions.measured(PATIENCE_MS);
  expect(await settled(slow)).toBe(false);
  await vi.advanceTimersByTimeAsync(PATIENCE_MS);
  expect(await settled(slow)).toBe(true);
});
