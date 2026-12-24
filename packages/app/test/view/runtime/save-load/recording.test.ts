import { demoWorldBase } from '@open-northland/world/game/world/index';
import type {
  ReplayCaptureFile,
  ReplayCaptureOptions,
} from '@open-northland/world/session/save-files/replay';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CaptureReplayFile,
  createSessionRecording,
} from '../../../../src/view/runtime/save-load/recording.js';
import { browserReplayStore } from '../../../../src/view/runtime/save-load/replay-store.js';
import { installFakeIndexedDb, resetFakeIndexedDb } from '../../../support/fake-idb.js';

const SEED = 7;
const { content } = demoWorldBase({});

/** A capture whose bytes count the captures made, stamped as the session asks. */
function captures(): CaptureReplayFile {
  let made = 0;
  return async (options: ReplayCaptureOptions): Promise<ReplayCaptureFile> => ({
    bytes: new Uint8Array([++made]),
    mapId: 'demo-test',
    seed: SEED,
    untilTick: made,
    savedAt: options.savedAt,
    startedAt: options.startedAt,
    identity: options.identity,
  });
}

const recordingOf = (capture: CaptureReplayFile | undefined) =>
  createSessionRecording({
    content,
    capture,
    store: browserReplayStore(),
    startedAt: undefined,
    room: undefined,
  });

beforeEach(() => {
  installFakeIndexedDb();
  resetFakeIndexedDb();
});

describe('createSessionRecording', () => {
  it('rewrites one slot with every capture, the one made as the world is left the last', async () => {
    const recording = recordingOf(captures());
    const pressed = recording.save();
    await recording.onLeave();
    expect(await pressed).toEqual({ kind: 'saved' });
    const [slot, ...others] = await browserReplayStore().list();
    expect(others).toEqual([]);
    expect(await browserReplayStore().read(slot?.id ?? '')).toEqual(new Uint8Array([2]));
  });

  it('writes nothing for a session that has run no tick or keeps no replay', async () => {
    await recordingOf(async () => null).onLeave();
    const none = recordingOf(undefined);
    expect([none.available, await none.save()]).toEqual([false, { kind: 'failed' }]);
    await none.onLeave();
    expect(await browserReplayStore().list()).toEqual([]);
  });

  it('gives a session up that cannot answer, so its world can still be left', async () => {
    const recording = recordingOf(() => new Promise(() => undefined));
    vi.useFakeTimers();
    try {
      let left = false;
      const leaving = recording.onLeave().then(() => {
        left = true;
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(left).toBe(true);
      await leaving;
    } finally {
      vi.useRealTimers();
    }
  });
});
