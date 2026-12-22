import type { VoiceClass } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { auditionShot, defaultBindings, SoundDriver, type SoundIndex } from '../../src/index.js';
import {
  FakeContext,
  type FakePanner,
  type FakeSource,
  flush,
  servingSoundBanks,
} from '../support/fake-audio.js';

/**
 * The gallery's way through the driver: auditioned shots pass the arbiter like a game frame's, and the
 * driver's running counts tell offered from started per lane, and count the steals.
 */

const AXE: readonly string[] = ['work/axe1.wav', 'work/axe2.wav', 'work/axe3.wav', 'work/axe4.wav'];
const AXE_GAIN = 0.6;
const BIRTH_TYPE = 23;
const BIRTH: readonly string[] = ['jingles/birth.wav'];
const PAN_LEFT = -0.5;
const ZOOM_1_1 = 1;
const CLIP_S = 10;

const index: SoundIndex = {
  groupsByName: new Map([['axe', AXE]]),
  groupsByLogicSoundType: new Map(),
  jinglesByMusicType: new Map([[BIRTH_TYPE, BIRTH]]),
  ambientLoopByName: new Map([['Meadow', 'ambient/meadow.wav']]),
  ambientByGroundPattern: new Map(),
  ambientByTerrainType: new Map(),
  groundLogicTypeByTerrainType: new Map(),
  groundLogicTypeByPattern: new Map(),
  humanVoices: new Map<number, Map<VoiceClass, never>>(),
  heroFigures: new Map(),
  animalCalls: new Map(),
  attackAlertsByTribe: new Map(),
  landscapeAmbienceByRecord: new Map(),
  murmurByTribe: new Map(),
  musicCultureByTribe: new Map(),
  poolGains: new Map([[AXE, AXE_GAIN]]),
  wavGains: new Map(),
};

function makeDriver(): { readonly driver: SoundDriver; readonly ctx: FakeContext } {
  const ctx = new FakeContext();
  const driver = new SoundDriver(index, defaultBindings(), {
    createContext: () => ctx as unknown as AudioContext,
    fetchBytes: servingSoundBanks(async () => new ArrayBuffer(CLIP_S)),
    random: () => 0,
  });
  return { driver, ctx };
}

describe('SoundDriver audition and stats', () => {
  it('plays an auditioned world shot through its panner at the chosen pan', async () => {
    const { driver, ctx } = makeDriver();
    await driver.resume();
    driver.audition(
      [auditionShot(index, AXE, { kind: 'world', layer: 'detail' }, 'a', PAN_LEFT)],
      [],
      ZOOM_1_1,
    );
    await flush();
    expect(ctx.sources).toHaveLength(1);
    const panner = (ctx.sources[0] as FakeSource).connectedTo[0] as FakePanner;
    expect(panner.pan.value).toBe(PAN_LEFT);
  });
});
