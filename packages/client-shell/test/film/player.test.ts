// @vitest-environment jsdom
import { DEFAULT_VOLUMES, volumeGain } from '@open-northland/audio';
import { messages } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilmSource } from '../../src/film/media.js';
import { type FilmEnd, type FilmSpec, playFilm } from '../../src/film/player.js';
import type { FilmSoundSource, FilmSoundState } from '../../src/film/sound.js';
import type { FilmSubtitles } from '../../src/film/subtitles.js';

/** Checks a settling promise at once, not at the 50 ms default. */
const SOON = { interval: 1 };

const PICTURE = '/films/intro.webm';
const SOUND = '/films/eng/intro.webm';
const TRACKS: FilmSource = { kind: 'tracks', picture: PICTURE, sound: SOUND };
const FILE: FilmSource = { kind: 'file', url: 'blob:film' };

function soundSettings(initial: Partial<FilmSoundState> = {}) {
  let settings: FilmSoundState = {
    soundEnabled: true,
    volumes: DEFAULT_VOLUMES,
    soundInBackground: false,
    pageInBackground: false,
    ...initial,
  };
  const listeners = new Set<() => void>();
  const source: FilmSoundSource = {
    current: () => settings,
    onChange(listener, signal) {
      listeners.add(listener);
      signal.addEventListener('abort', () => listeners.delete(listener));
    },
  };
  return {
    source,
    change(patch: Partial<FilmSoundState>) {
      settings = { ...settings, ...patch };
      for (const listener of listeners) listener();
    },
  };
}

function silencer() {
  const state = { taken: 0, given: 0 };
  return {
    state,
    silence: () => {
      state.taken++;
      return () => {
        state.given++;
      };
    },
  };
}

let plane: HTMLElement;

function play(spec: Partial<FilmSpec> = {}): Promise<FilmEnd> {
  return playFilm({
    source: TRACKS,
    host: { kind: 'hud', plane },
    size: 'full',
    sound: soundSettings().source,
    ...spec,
  });
}

function film(): HTMLElement {
  const root = document.querySelector<HTMLElement>('.on-film');
  if (root === null) throw new Error('no film');
  return root;
}

function media(): { video: HTMLVideoElement; sound: HTMLMediaElement } {
  const video = film().querySelector('video');
  const sound = film().querySelector('audio') ?? video;
  if (video === null || sound === null) throw new Error('no film media');
  return { video, sound };
}

function controlButtons(): { play: HTMLButtonElement; skip: HTMLButtonElement } {
  const [playButton, skip] = film().querySelectorAll<HTMLButtonElement>('.on-film__controls button');
  if (playButton === undefined || skip === undefined) throw new Error('no film controls');
  return { play: playButton, skip };
}

function sizeSwitch(): HTMLButtonElement {
  const button = film().querySelector<HTMLButtonElement>('.on-film__size');
  if (button === null) throw new Error('no size switch');
  return button;
}

/** jsdom plays nothing; a track's natural end is its `ended` flag and event. */
function endTrack(element: HTMLMediaElement): void {
  Object.defineProperty(element, 'ended', { value: true });
  element.dispatchEvent(new Event('ended'));
}

/** Resolves to how `done` settled by the next macrotask, or null while it is pending. */
async function settled(done: Promise<FilmEnd>): Promise<FilmEnd | null> {
  let end: FilmEnd | null = null;
  void done.then((value) => (end = value));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return end;
}

function key(target: HTMLElement, name: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, 'play').mockResolvedValue();
  vi.spyOn(media, 'pause').mockReturnValue();
  vi.spyOn(media, 'load').mockReturnValue();
  // A browser's media element reports no error until one happens; jsdom has no `error` at all.
  Object.defineProperty(HTMLMediaElement.prototype, 'error', { configurable: true, get: () => null });
  plane = document.createElement('div');
  plane.className = 'on-hud';
  document.body.append(plane);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLMediaElement.prototype, 'error');
  document.body.replaceChildren();
});

describe('a film', () => {
  it('plays a campaign picture muted beside its sound track, and a single file with its own sound', async () => {
    void play();
    expect(media().video.getAttribute('src')).toBe(PICTURE);
    expect(media().video.muted).toBe(true);
    expect(media().sound.getAttribute('src')).toBe(SOUND);
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2), SOON);
    document.body.replaceChildren(plane);
    plane.replaceChildren();

    void play({ source: FILE });
    expect(film().querySelectorAll('video, audio')).toHaveLength(1);
    expect(media().video.getAttribute('src')).toBe('blob:film');
    expect(media().video.muted).toBe(false);
  });

  it('tells how it closed: ended, skipped, aborted, or failed and left', async () => {
    const ended = play({ source: FILE });
    endTrack(media().video);
    expect(await ended).toBe('ended');

    const skipped = play();
    const { video, sound } = media();
    controlButtons().skip.click();
    expect(await skipped).toBe('skipped');
    expect([video.hasAttribute('src'), sound.hasAttribute('src'), video.isConnected]).toEqual([
      false,
      false,
      false,
    ]);

    const abort = new AbortController();
    const aborted = play({ signal: abort.signal });
    abort.abort();
    expect(await aborted).toBe('aborted');

    const failed = play();
    media().video.dispatchEvent(new Event('error'));
    controlButtons().skip.click();
    expect(await failed).toBe('failed');
  });

  it('holds the music silent once and gives it back once, however it closes', async () => {
    for (const close of ['skip', 'end', 'fail', 'abort'] as const) {
      const { silence, state } = silencer();
      const abort = new AbortController();
      const done = play({ silenceMusic: silence, signal: abort.signal });
      expect(state).toEqual({ taken: 1, given: 0 });
      if (close === 'skip') controlButtons().skip.click();
      if (close === 'end') {
        endTrack(media().video);
        endTrack(media().sound);
      }
      if (close === 'fail') {
        media().video.dispatchEvent(new Event('error'));
        expect(state).toEqual({ taken: 1, given: 1 });
        controlButtons().skip.click();
      }
      if (close === 'abort') abort.abort();
      await done;
      expect(state, close).toEqual({ taken: 1, given: 1 });
    }
  });

  it('shows the row under a windowed picture only for a refused start or a failure', async () => {
    const row = (): HTMLElement | null => film().querySelector('.on-film__controls');
    void play({ size: 'window' });
    expect(row()?.hidden).toBe(true);
    sizeSwitch().click();
    expect([row()?.hidden, controlButtons().skip.hidden]).toEqual([false, false]);
    sizeSwitch().click();
    expect(row()?.hidden).toBe(true);
    media().video.dispatchEvent(new Event('error'));
    expect([row()?.hidden, controlButtons().skip.hidden]).toEqual([false, false]);
    plane.replaceChildren();

    const started = vi.mocked(HTMLMediaElement.prototype.play);
    started.mockRejectedValue(new DOMException('', 'NotAllowedError'));
    void play({ size: 'window' });
    await vi.waitFor(() => expect(controlButtons().play.hidden).toBe(false), SOON);
    expect([row()?.hidden, controlButtons().skip.hidden]).toEqual([false, true]);
    started.mockResolvedValue();
    controlButtons().play.click();
    expect(row()?.hidden).toBe(true);
  });

  it('keeps Play hidden and only Skip when the picture fails during its pending start', async () => {
    const starts: ((error: DOMException) => void)[] = [];
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(
      () => new Promise<void>((_resolve, reject) => starts.push(reject)),
    );
    const done = play();
    const { play: playButton, skip } = controlButtons();
    media().video.dispatchEvent(new Event('error'));
    // The browser fires `error`, then rejects the pending start with NotSupportedError.
    for (const reject of starts) reject(new DOMException('no source', 'NotSupportedError'));
    expect(await settled(done)).toBeNull();
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(playButton.hidden).toBe(true);
    expect(document.activeElement).toBe(skip);
    expect(film().querySelector('[role="status"]')?.textContent).toBe(messages().film.failed);
    skip.click();
    expect(await settled(done)).toBe('failed');
  });

  it('fails a film past its bounds once its metadata loads', async () => {
    const done = play({ source: FILE, bounds: { width: 854, height: 480, seconds: 60 } });
    const { video } = media();
    Object.defineProperties(video, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
      duration: { value: 30 },
    });
    video.dispatchEvent(new Event('loadedmetadata'));
    expect(video.hasAttribute('src')).toBe(false);
    expect(film().querySelector('[role="status"]')?.textContent).toBe(messages().film.failed);
    controlButtons().skip.click();
    expect(await done).toBe('failed');
  });

  it('follows the master volume and sound off, live', () => {
    const sound = soundSettings({ volumes: { ...DEFAULT_VOLUMES, master: 50 } });
    void play({ source: FILE, sound: sound.source });
    const { video } = media();
    expect(video.volume).toBeCloseTo(volumeGain(50));
    sound.change({ volumes: { ...DEFAULT_VOLUMES, master: 100, ui: 0, music: 0 } });
    expect(video.volume).toBe(1);
    sound.change({ soundEnabled: false });
    expect(video.muted).toBe(true);
  });
});

describe('the film sizes', () => {
  it('switches between full size and a window over the same media, leaving the plane usable only in a window', () => {
    const region = document.createElement('section');
    plane.append(region);
    void play();
    const { video, sound } = media();
    expect(film().classList.contains('on-film--full')).toBe(true);
    expect(film().getAttribute('aria-modal')).toBe('true');
    expect(region.inert).toBe(true);
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    sizeSwitch().click();
    expect(film().classList.contains('on-film--full')).toBe(false);
    expect(film().hasAttribute('aria-modal')).toBe(false);
    expect(region.inert).toBeFalsy();
    expect(sizeSwitch().getAttribute('aria-label')).toBe(messages().film.fullSize);
    sizeSwitch().click();
    expect(region.inert).toBe(true);
    expect(media()).toEqual({ video, sound });
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
  });

  it('opens in a window without taking the keyboard, and gives the plane back when it closes', async () => {
    const region = document.createElement('button');
    plane.append(region);
    region.focus();
    const done = play({ size: 'window' });
    expect(document.activeElement).toBe(region);
    expect(region.inert).toBeFalsy();
    sizeSwitch().click();
    expect(region.inert).toBe(true);
    controlButtons().skip.click();
    await done;
    expect(region.inert).toBeFalsy();
  });
});

describe('the film keyboard', () => {
  it('keeps its keys from the page and skips on Escape', async () => {
    const pageKeys: string[] = [];
    const onPageKey = (event: KeyboardEvent): void => {
      pageKeys.push(event.key);
    };
    window.addEventListener('keydown', onPageKey);
    try {
      const done = play();
      const root = film();
      // A click on a non-focusable child focuses its nearest focusable ancestor: the film.
      expect(root.tabIndex).toBe(-1);
      for (const name of [' ', 'ArrowLeft', 'ArrowRight']) key(root, name);
      expect(pageKeys).toEqual([]);
      expect(await settled(done)).toBeNull();
      key(root, 'Escape');
      expect(pageKeys).toEqual([]);
      expect(await settled(done)).toBe('skipped');
    } finally {
      window.removeEventListener('keydown', onPageKey);
    }
  });

  it('gives focus back to what was focused as it opened, or to the control its caller names', async () => {
    const [opener, poster] = [document.createElement('button'), document.createElement('button')];
    plane.append(opener, poster);
    opener.focus();
    const first = play();
    key(film(), 'Escape');
    await first;
    expect(document.activeElement).toBe(opener);
    const second = play({ returnFocus: poster });
    key(film(), 'Escape');
    await second;
    expect(document.activeElement).toBe(poster);
  });
});

describe('film subtitles', () => {
  const SRT =
    '1\n00:00:01,000 --> 00:00:03,500\nFirst line.\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond line.\n';
  let lifetime: AbortController;
  beforeEach(() => {
    lifetime = new AbortController();
  });
  afterEach(() => {
    lifetime.abort();
  });
  type Loader = (signal: AbortSignal) => Promise<string>;
  type Texts = Readonly<Partial<Record<'eng' | 'pol' | 'chs', Loader>>>;
  function subtitles(texts: Texts, visible: boolean): FilmSubtitles {
    return {
      visible,
      tracks: (Object.entries(texts) as ['eng' | 'pol' | 'chs', Loader][]).map(([language, text]) => ({
        language,
        text,
      })),
    };
  }
  function start(visible = true, texts: Texts = { eng: async () => SRT }) {
    void play({ signal: lifetime.signal, subtitles: subtitles(texts, visible) });
    const root = film();
    const { video } = media();
    Object.defineProperty(video, 'duration', { configurable: true, value: 100 });
    const box = root.querySelector('.on-film__subtitles') as HTMLElement;
    const toggle = root.querySelector('.on-film__captions') as HTMLButtonElement;
    const language = root.querySelector('.on-film__language') as HTMLButtonElement;
    const menu = root.querySelector('.on-film__languages') as HTMLElement;
    const advance = (time: number) => {
      video.currentTime = time;
      video.dispatchEvent(new Event('timeupdate'));
    };
    return { root, box, toggle, language, menu, advance };
  }
  const delayed = () => {
    let complete: (text: string) => void = () => {};
    const text = new Promise<string>((resolve) => {
      complete = resolve;
    });
    return { text: () => text, complete };
  };

  it('starts captions hidden where asked and shows them with the button', async () => {
    const t = start(false);
    await vi.waitFor(() => expect(t.toggle.hidden).toBe(false), SOON);
    t.advance(2);
    expect(t.box.hidden).toBe(true);
    expect(t.toggle.getAttribute('aria-pressed')).toBe('false');
    expect(t.toggle.title).toBe(`${messages().film.subtitles} (C)`);
    t.toggle.click();
    expect(t.box.hidden).toBe(false);
    expect(t.box.textContent).toBe('First line.');
    expect(t.toggle.title).toBe(`${messages().film.subtitlesOff} (C)`);
    t.toggle.click();
    expect(t.box.hidden).toBe(true);
  });

  it('refreshes at once when the keyboard shows captions again after a seek', async () => {
    const t = start();
    await vi.waitFor(() => expect(t.box.hidden).toBe(false));
    t.advance(2);
    expect(t.box.textContent).toBe('First line.');
    key(t.root, 'c');
    t.advance(5);
    expect(t.box.hidden).toBe(true);
    key(t.root, 'C');
    expect(t.box.hidden).toBe(false);
    expect(t.box.textContent).toBe('Second line.');
  });

  it('selects a language from its menu without changing playback', async () => {
    const t = start(true, { eng: async () => SRT, chs: async () => SRT.replace('First line.', '译文') });
    await vi.waitFor(() => expect(t.language.hidden).toBe(false), SOON);
    t.advance(2);
    expect(t.box.textContent).toBe('First line.');
    expect(t.language.textContent).toBe('EN');
    t.toggle.click();
    t.language.click();
    expect(t.menu.hidden).toBe(false);
    (t.menu.querySelector('[data-language=chs]') as HTMLButtonElement).click();
    expect(t.menu.hidden).toBe(true);
    expect(t.box.hidden).toBe(false);
    expect(t.box.textContent).toBe('译文');
    expect(t.box.firstElementChild?.getAttribute('lang')).toBe('zh-Hans');
    expect(t.language.textContent).toBe('ZH');
    expect(media().video.currentTime).toBe(2);
  });

  it("keeps preference order, the menu's focus and the viewer's choice whatever order the tracks arrive in", async () => {
    const english = delayed();
    const polish = delayed();
    const t = start(true, { eng: english.text, pol: polish.text, chs: async () => SRT });
    await vi.waitFor(() => expect(t.toggle.hidden).toBe(false), SOON);
    t.toggle.click();
    t.language.click();
    const focused = document.activeElement;
    polish.complete(SRT);
    english.complete(SRT);
    await vi.waitFor(() => expect(t.menu.querySelectorAll('[role=menuitemradio]')).toHaveLength(3), SOON);
    expect(document.activeElement).toBe(focused);
    expect(
      [...t.menu.querySelectorAll<HTMLElement>('[role=menuitemradio]')].map((item) => item.dataset.language),
    ).toEqual(['eng', 'pol', 'chs']);
    expect(t.box.hidden).toBe(true);
  });

  it('leaves out a track that fails to load, and the film plays on', async () => {
    const t = start(true, {
      eng: async () => {
        throw new Error('no file');
      },
      chs: async () => SRT.replace('First line.', '译文'),
    });
    await vi.waitFor(() => expect(t.toggle.hidden).toBe(false), SOON);
    t.advance(2);
    expect(t.box.textContent).toBe('译文');
    expect(t.language.hidden).toBe(true);
    expect(t.root.isConnected).toBe(true);
  });
});
