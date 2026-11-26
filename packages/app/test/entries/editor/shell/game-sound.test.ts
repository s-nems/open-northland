// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGameSoundPlayer,
  createPreviewButtons,
  type GameSound,
} from '../../../../src/entries/editor/shell/game-sound.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { musicTrack, stubMedia, testSoundPlayer } from '../../../support/game-sounds.js';

const HORN: GameSound = { kind: 'sound', id: 56 };
const BELL: GameSound = { kind: 'sound', id: 57 };
/** A sound id whose group the data leaves silent. */
const QUIET: GameSound = { kind: 'sound', id: 58 };
/** The viking theme, a piece the music table names, and the culture mission, which it names none for. */
const THEME: GameSound = { kind: 'music', piece: 2 };
const NO_SEGMENT: GameSound = { kind: 'music', piece: 1 };
/** An attack piece the test's manifest did not render. */
const UNRENDERED: GameSound = { kind: 'music', piece: 6 };

const player = () =>
  testSoundPlayer(
    [
      { id: 56, name: 'Magic Horn', clips: ['static/horn.wav', 'static/horn2.wav'] },
      { id: 57, name: 'Bell', clips: ['static/bell.wav'] },
      { id: 58, name: 'Quiet', clips: [] },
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
  it('plays the first clip of a sound id, one sound at a time, and stops it on a second press', () => {
    const sounds = player();
    sounds.toggle(HORN);
    expect(media.playing()?.getAttribute('src')).toMatch(/\/sounds\/static\/horn\.flac$/);
    sounds.toggle(BELL);
    expect([sounds.state(HORN), sounds.state(BELL)]).toEqual(['idle', 'playing']);
    expect(media.playing()?.getAttribute('src')).toMatch(/\/sounds\/static\/bell\.flac$/);
    sounds.toggle(BELL);
    expect([sounds.state(BELL), media.playing()]).toEqual(['idle', null]);
  });

  it('ends a sound when its clip ends, and tells its listeners each change', () => {
    const sounds = player();
    const heard: string[] = [];
    sounds.listen(() => heard.push(sounds.state(HORN)));
    sounds.toggle(HORN);
    media.playing()?.dispatchEvent(new Event('ended'));
    expect(heard).toEqual(['playing', 'idle']);
  });

  it('plays a music piece as its stem’s rendered track, read from the manifest once asked', async () => {
    const manifest = vi.fn(async () => ({
      tracks: { theme_viking_neutral: musicTrack('theme_viking_neutral.ogg') },
    }));
    const sounds = createGameSoundPlayer(() => [], manifest);
    expect(manifest).not.toHaveBeenCalled();
    sounds.toggle(THEME);
    expect(sounds.state(THEME)).toBe('playing');
    await settled();
    expect(media.playing()?.getAttribute('src')).toMatch(/\/music\/theme_viking_neutral\.ogg$/);
    // A stop while the manifest loads plays nothing once it arrives.
    sounds.toggle(THEME);
    sounds.toggle(THEME);
    sounds.stop();
    await settled();
    expect(media.playing()).toBeNull();
  });

  it('plays one element for a piece pressed, stopped and pressed again before the manifest arrives', async () => {
    let arrive: (manifest: { tracks: Record<string, ReturnType<typeof musicTrack>> }) => void = () => {};
    const manifest = new Promise<{ tracks: Record<string, ReturnType<typeof musicTrack>> }>((resolve) => {
      arrive = resolve;
    });
    const started = vi.spyOn(HTMLMediaElement.prototype, 'play');
    const sounds = createGameSoundPlayer(
      () => [],
      () => manifest,
    );
    sounds.toggle(THEME);
    sounds.toggle(THEME);
    sounds.toggle(THEME);
    arrive({ tracks: { theme_viking_neutral: musicTrack('theme_viking_neutral.ogg') } });
    await settled();
    expect(started).toHaveBeenCalledTimes(1);
    expect(sounds.state(THEME)).toBe('playing');
  });

  it('asks for the music manifest again on the next piece after a read that brought none', async () => {
    const read = vi
      .fn<() => Promise<{ tracks: Record<string, ReturnType<typeof musicTrack>> } | null>>()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ tracks: { theme_viking_neutral: musicTrack('theme_viking_neutral.ogg') } });
    const sounds = createGameSoundPlayer(() => [], read);
    for (const _ of ['none', 'refused']) {
      sounds.toggle(THEME);
      await settled();
      expect(sounds.state(THEME)).toBe('failed');
    }
    sounds.toggle(THEME);
    await settled();
    expect([sounds.state(THEME), read.mock.calls.length]).toEqual(['playing', 3]);
  });

  it('knows what the content holds nothing to play for, and fails what it cannot play', async () => {
    const sounds = player();
    expect([sounds.has(HORN), sounds.has(QUIET), sounds.has(THEME), sounds.has(NO_SEGMENT)]).toEqual([
      true,
      false,
      true,
      false,
    ]);
    sounds.toggle(UNRENDERED);
    await settled();
    expect(sounds.state(UNRENDERED)).toBe('failed');
    sounds.toggle(HORN);
    media.playing()?.dispatchEvent(new Event('error'));
    expect([sounds.state(HORN), sounds.state(UNRENDERED)]).toEqual(['failed', 'idle']);
  });

  it('fails a sound the browser refuses to play', async () => {
    vi.restoreAllMocks();
    stubMedia(true);
    const sounds = player();
    sounds.toggle(HORN);
    await settled();
    expect(sounds.state(HORN)).toBe('failed');
  });
});

describe('the play buttons of game sounds', () => {
  it('follow the player, are unavailable with the reason for a silent sound, and say which one failed', async () => {
    const words = (await loadEditorMessages('pol')).shell.preview;
    const sounds = player();
    const note = document.createElement('p');
    const buttons = createPreviewButtons(sounds, words, note);
    const horn = buttons.button();
    horn.show({ sound: HORN, name: 'Magic Horn', silent: 'cichy' });
    const quiet = buttons.button();
    quiet.show({ sound: QUIET, name: 'Quiet', silent: 'cichy' });
    expect(horn.element.getAttribute('aria-label')).toBe('Odtwórz: Magic Horn');
    expect([quiet.element.getAttribute('aria-disabled'), quiet.element.dataset.tip]).toEqual([
      'true',
      'cichy',
    ]);
    horn.element.click();
    expect([horn.element.getAttribute('aria-label'), horn.element.getAttribute('aria-pressed')]).toEqual([
      'Zatrzymaj: Magic Horn',
      'true',
    ]);
    quiet.element.click();
    expect(sounds.state(HORN)).toBe('playing');
    media.playing()?.dispatchEvent(new Event('error'));
    expect([note.hidden, note.textContent]).toEqual([false, words.failed.replace('{name}', 'Magic Horn')]);
    buttons.dispose();
    sounds.toggle(HORN);
    expect(horn.element.getAttribute('aria-pressed')).toBe('false');
  });
});
