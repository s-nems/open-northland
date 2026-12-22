import { SOUND_EXTENSIONS, soundClipPath } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { BUS_PREVIEWS, buildSoundIndex, defaultBindings, SoundDriver } from '../../../src/index.js';
import {
  FakeContext,
  type FakeGain,
  type FakePanner,
  type FakeSource,
  flush,
  servingSoundBanks,
} from '../../support/fake-audio.js';
import { mixerGraph } from '../../support/mixer-graph.js';

/** A settings slider's test button plays one short clip on its own bus. */

describe('bus preview', () => {
  it('plays a preview through the driver once audio runs', async () => {
    const fetched: string[] = [];
    const ctx = new FakeContext();
    const index = buildSoundIndex(
      { staticGroups: [], ambient: [], jingles: [], humanVoices: [], animalCalls: [], attackAlerts: [] },
      [],
      [],
    );
    const driver = new SoundDriver(index, defaultBindings(), {
      createContext: () => ctx as unknown as AudioContext,
      fetchBytes: servingSoundBanks(async (url) => {
        fetched.push(url);
        return new ArrayBuffer(1);
      }),
    });
    driver.previewBus('world');
    await flush();
    expect(fetched).toEqual([]);
    await driver.resume();
    driver.previewBus('world');
    driver.previewBus('music');
    await flush();
    const world = soundClipPath(BUS_PREVIEWS.world?.files[0] ?? '', SOUND_EXTENSIONS.lossless);
    expect(fetched.filter((url) => url.endsWith(world))).toHaveLength(1);
    expect(ctx.sources).toHaveLength(1);
    const source = ctx.sources[0] as FakeSource;
    const entry = ((source.connectedTo[0] as FakePanner).connectedTo[0] as FakeGain).connectedTo[0];
    expect(entry).toBe(mixerGraph(ctx).buses.world);
  });
});
