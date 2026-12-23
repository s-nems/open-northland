import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOUNDS_BASE_URL,
  type OneShot,
  VOICE_DUCK_DIP_S,
  VOICE_DUCK_RELEASE_S,
  VOICE_MUSIC_DUCK_DB,
  WebAudioEngine,
} from '../../../src/index.js';
import { FakeContext, type FakeGain, flush, servingSoundBanks } from '../../support/fake-audio.js';
import { mixerGraph } from '../../support/mixer-graph.js';

/**
 * The music's dip under a spoken line: an answer, a selection's line or an alert holds the music bus
 * a few dB down for its decoded wav, overlapping lines share one hold at one depth, and the lift is
 * scheduled on the audio clock to ramp back over its own release.
 */

/** The fake decoder makes a wav last as many seconds as it has bytes. */
const LINE_S = 2;
const LONG_LINE_S = 3;
const DUCKED = 10 ** (VOICE_MUSIC_DUCK_DB / 20);

function makeEngine(): { readonly engine: WebAudioEngine; readonly ctx: FakeContext } {
  const ctx = new FakeContext();
  const engine = new WebAudioEngine({
    createContext: () => ctx as unknown as AudioContext,
    fetchBytes: servingSoundBanks(
      async (url) => new ArrayBuffer(url === `${DEFAULT_SOUNDS_BASE_URL}long.flac` ? LONG_LINE_S : LINE_S),
    ),
  });
  return { engine, ctx };
}

function line(file: string, extra: Partial<OneShot> = {}): OneShot {
  return { files: [file], gain: 1, pan: 0, key: file, duckMusicDb: VOICE_MUSIC_DUCK_DB, ...extra };
}

/** The voice duck: the gain the jingle duck feeds on the music's way to the master. */
function voiceDuckOf(ctx: FakeContext): FakeGain {
  return mixerGraph(ctx).duck.connectedTo[0] as FakeGain;
}

async function play(engine: WebAudioEngine, shots: readonly OneShot[]): Promise<void> {
  engine.apply({ oneShots: shots, ambient: [] });
  await flush(); // a dip lands with its wav, once the load resolves
}

describe('voice duck', () => {
  it('dips the music under a line, leaving the jingle duck and the other buses alone', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const { master, buses, duck: jingleDuck } = mixerGraph(ctx);
    const voiceDuck = voiceDuckOf(ctx);
    expect(voiceDuck.connectedTo).toEqual([master]);
    await play(engine, [line('ok.wav')]);
    expect(voiceDuck.gain.ramps[0]).toEqual({ value: DUCKED, time: VOICE_DUCK_DIP_S });
    expect(jingleDuck.gain.ramps).toHaveLength(0);
    for (const bus of [buses.ui, buses.responses, buses.world]) expect(bus.gain.ramps).toHaveLength(0);
  });

  it('schedules its lift at the end of the decoded line with no later frame', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const voiceDuck = voiceDuckOf(ctx);
    await play(engine, [line('ok.wav')]);
    expect(voiceDuck.gain.events.slice(-2)).toEqual([
      { kind: 'set', value: DUCKED, time: LINE_S },
      { kind: 'ramp', value: 1, time: LINE_S + VOICE_DUCK_RELEASE_S },
    ]);
  });
});
