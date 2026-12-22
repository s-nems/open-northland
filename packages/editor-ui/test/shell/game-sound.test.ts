// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameSoundPlayer, type GameSound } from '../../src/shell/game-sound.js';
import { musicTrack, stubMedia, stubObjectUrls, testSoundPlayer } from '../support/game-sounds.js';

const HORN: GameSound = { kind: 'sound', sound: 'openWoodenChest' };
const BELL: GameSound = { kind: 'sound', sound: 'openMagicalChest' };
/** A sound whose group the data leaves silent. */
const QUIET: GameSound = { kind: 'sound', sound: 'switch' };
const THEME: GameSound = { kind: 'music', piece: 'cultureViking' };
/** An attack piece the test's manifest did not render. */
const UNRENDERED: GameSound = { kind: 'music', piece: 'attackViking' };

const player = () =>
  testSoundPlayer(
    [
      { sound: 'openWoodenChest', label: 'Magic Horn', clips: ['static/horn.wav', 'static/horn2.wav'] },
      { sound: 'openMagicalChest', label: 'Bell', clips: ['static/bell.wav'] },
      { sound: 'switch', label: 'Quiet', clips: [] },
    ],
    { theme_viking_neutral: musicTrack('theme_viking_neutral.ogg') },
  );
/** Lets the music manifest's answer and a play's promise settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

let media: ReturnType<typeof stubMedia>;
beforeEach(() => {
  media = stubMedia();
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("the editor's player of the game's sounds", () => {
  it('plays the first clip of a sound, one sound at a time, and stops it on a second press', () => {
    const sounds = player();
    sounds.toggle(HORN);
    expect(media.playing()?.getAttribute('src')).toMatch(/\/sounds\/static\/horn\.flac$/);
    sounds.toggle(BELL);
    expect([sounds.state(HORN), sounds.state(BELL)]).toEqual(['idle', 'playing']);
    expect(media.playing()?.getAttribute('src')).toMatch(/\/sounds\/static\/bell\.flac$/);
    sounds.toggle(BELL);
    expect([sounds.state(BELL), media.playing()]).toEqual(['idle', null]);
  });

  it("plays a map's recording from the bytes the session holds, and gives its URL back once it stops", () => {
    const { revoked } = stubObjectUrls();
    const held = '1111111111111111';
    const sounds = testSoundPlayer([], {}, (asset) =>
      asset === held ? { type: 'audio/ogg', bytes: new Uint8Array([1]) } : undefined,
    );
    const recording: GameSound = { kind: 'recording', asset: held };
    expect([sounds.has(recording), sounds.has({ kind: 'recording', asset: '2222222222222222' })]).toEqual([
      true,
      false,
    ]);
    sounds.toggle(recording);
    expect(media.playing()?.getAttribute('src')).toBe('blob:0');
    sounds.stop();
    expect(revoked).toEqual(['blob:0']);
  });

  it('plays one element for a piece pressed, stopped and pressed again before the manifest arrives', async () => {
    let arrive: (manifest: { tracks: Record<string, ReturnType<typeof musicTrack>> }) => void = () => {};
    const manifest = new Promise<{ tracks: Record<string, ReturnType<typeof musicTrack>> }>((resolve) => {
      arrive = resolve;
    });
    const started = vi.spyOn(HTMLMediaElement.prototype, 'play');
    const sounds = createGameSoundPlayer({ clips: () => [], manifest: () => manifest });
    sounds.toggle(THEME);
    sounds.toggle(THEME);
    sounds.toggle(THEME);
    arrive({ tracks: { theme_viking_neutral: musicTrack('theme_viking_neutral.ogg') } });
    await settled();
    expect(started).toHaveBeenCalledTimes(1);
    expect(sounds.state(THEME)).toBe('playing');
  });

  it('knows what the content holds nothing to play for, and fails what it cannot play', async () => {
    const sounds = player();
    expect([sounds.has(HORN), sounds.has(QUIET), sounds.has(THEME)]).toEqual([true, false, true]);
    sounds.toggle(UNRENDERED);
    await settled();
    expect(sounds.state(UNRENDERED)).toBe('failed');
    sounds.toggle(HORN);
    media.playing()?.dispatchEvent(new Event('error'));
    expect([sounds.state(HORN), sounds.state(UNRENDERED)]).toEqual(['failed', 'idle']);
  });
});
