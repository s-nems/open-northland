// @vitest-environment jsdom
import { DEFAULT_VOLUMES } from '@open-northland/audio';
import type { FilmSoundSource } from '@open-northland/client-shell/film/sound';
import type { MapFilmFiles } from '@open-northland/content/map-source/films';
import type { SimEvent } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import { playMapFilm } from '../../../src/film/map-film.js';
import { createPauseHolds } from '../../../src/view/runtime/pause-holds.js';
import { createScriptFilms, type ScriptFilmsDeps } from '../../../src/view/script/films.js';

vi.mock('../../../src/film/map-film.js', async (actual) => {
  const real = await actual<typeof import('../../../src/film/map-film.js')>();
  return { ...real, playMapFilm: vi.fn(real.playMapFilm) };
});

const FILMS = ['f00d', 'beef'];
const SOUND: FilmSoundSource = {
  current: () => ({
    soundEnabled: true,
    volumes: DEFAULT_VOLUMES,
    soundInBackground: false,
    pageInBackground: false,
  }),
  onChange: () => undefined,
};
const EXIT: SimEvent = { kind: 'missionExit', mission: 1 };
const filmFor = (seat: number | null, place = 0): SimEvent => ({ kind: 'missionFilm', film: place, seat });
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A map copy that lacks every film it lists, so a film tried ends at once as missing. */
const LACKING: MapFilmFiles = {
  idAt: (place) => FILMS[place] ?? null,
  label: () => undefined,
  subtitleLanguages: () => [],
  lacks: () => false,
  subtitles: () => Promise.reject(new Error('none')),
  load: async () => null,
};

function world(overrides: Partial<ScriptFilmsDeps> = {}) {
  let paused = false;
  let verdictHeld = false;
  const pauses = createPauseHolds(
    {
      forcePause: () => {
        paused = true;
      },
      releaseForcedPause: () => {
        paused = false;
      },
    },
    true,
  );
  const passed: string[] = [];
  const films = createScriptFilms({
    files: LACKING,
    plane: document.createElement('div'),
    clock: 'single',
    showBriefings: true,
    seat: () => 1,
    language: () => 'eng',
    sound: Promise.resolve(SOUND),
    stopNarration: () => undefined,
    pauses,
    suspendVerdict: (held) => {
      verdictHeld = held;
    },
    signal: new AbortController().signal,
    ...overrides,
  });
  const send = (events: readonly SimEvent[]): void =>
    films.events(events, (batch) => passed.push(...batch.map((event) => event.kind)));
  return { films, send, passed, paused: () => paused, verdictHeld: () => verdictHeld };
}

describe('a map`s films in the running game', () => {
  it('tries only the films of the viewer`s seat or every seat; another seat`s passes untried', async () => {
    const own = world();
    own.send([filmFor(1)]);
    own.send([filmFor(0, 1)]);
    await settled();
    expect(own.films.book.missing('f00d')).toBe(true);
    expect(own.films.book.missing('beef')).toBe(false);
    const everyone = world({ seat: () => null });
    everyone.send([filmFor(null), filmFor(2, 1)]);
    await settled();
    expect(everyone.films.book.missing('f00d')).toBe(true);
    expect(everyone.films.book.missing('beef')).toBe(false);
  });

  it('plays no rule`s film where briefings are off or in a recording played back', async () => {
    for (const quiet of [world({ showBriefings: false }), world({ clock: 'replay' })]) {
      quiet.send([filmFor(null), EXIT]);
      await settled();
      expect(quiet.films.book.missing('f00d')).toBe(false);
      expect(quiet.passed).toEqual(['missionFilm', 'missionExit']);
    }
  });

  it('in single player holds the game and the verdict until a film that cannot play is passed over', async () => {
    const t = world();
    const version = t.films.version();
    t.send([filmFor(1), EXIT]);
    expect(t.paused()).toBe(true);
    expect(t.verdictHeld()).toBe(true);
    expect(t.films.holding()).toBe(true);
    expect(t.passed).toEqual([]);
    await settled();
    expect(t.passed).toEqual(['missionFilm', 'missionExit']);
    expect([t.paused(), t.verdictHeld(), t.films.holding()]).toEqual([false, false, false]);
    expect(t.films.version()).not.toBe(version);
  });

  it('with a shared clock holds nothing: the events go on and the game runs', async () => {
    const t = world({ clock: 'shared' });
    t.send([filmFor(1), EXIT]);
    expect(t.passed).toEqual(['missionFilm', 'missionExit']);
    expect(t.paused()).toBe(false);
    await settled();
    expect(t.films.book.missing('f00d')).toBe(true);
  });

  it('holds a single-player game while a poster`s film plays, and marks a film the copy lacks', async () => {
    let narrationStops = 0;
    const t = world({ stopNarration: () => narrationStops++ });
    t.films.book.play('f00d');
    expect(t.paused()).toBe(true);
    await settled();
    expect(narrationStops, 'a page`s spoken briefing stops for the film').toBe(1);
    expect(t.paused()).toBe(false);
    expect(t.films.book.missing('f00d')).toBe(true);
  });

  it('marks from the start a film the copy is known to lack, reading no file for it', async () => {
    const loads: string[] = [];
    const t = world({
      files: {
        ...LACKING,
        lacks: (id) => id === 'beef',
        load: async (id) => {
          loads.push(id);
          return null;
        },
      },
    });
    expect([t.films.book.missing('f00d'), t.films.book.missing('beef')]).toEqual([false, true]);
    expect(loads).toEqual([]);
  });
});

/** A copy whose films each take as long as the test lets them: a load waits for `finish`. */
function slowFiles() {
  const loads: string[] = [];
  const finishes: (() => void)[] = [];
  const files: MapFilmFiles = {
    ...LACKING,
    load: (id) => {
      loads.push(id);
      return new Promise((resolve) => finishes.push(() => resolve(null)));
    },
  };
  const finish = async (): Promise<void> => {
    finishes.shift()?.();
    await settled();
  };
  return { files, loads, finish };
}

describe('films taking turns in single player', () => {
  it('lets a poster opened under a rule`s film wait for it, and keeps the gate shut until both ended', async () => {
    const slow = slowFiles();
    const t = world({ files: slow.files });
    t.send([filmFor(1), EXIT]);
    await settled();
    t.films.book.play('beef');
    await settled();
    expect(slow.loads).toEqual(['f00d']);
    await slow.finish();
    expect(slow.loads).toEqual(['f00d', 'beef']);
    expect(t.passed).toEqual([]);
    expect(t.films.holding()).toBe(true);
    await slow.finish();
    expect(t.passed).toEqual(['missionFilm', 'missionExit']);
    expect([t.paused(), t.films.holding()]).toEqual([false, false]);
  });

  it('gives focus back to the poster pressed, though focus moved while its film waited for a rule`s', async () => {
    const slow = slowFiles();
    const t = world({ files: slow.files });
    t.send([filmFor(1)]);
    await settled();
    const [poster, elsewhere] = [document.createElement('button'), document.createElement('button')];
    document.body.append(poster, elsewhere);
    poster.focus();
    t.films.book.play('beef');
    elsewhere.focus();
    await slow.finish();
    expect(slow.loads).toEqual(['f00d', 'beef']);
    expect(vi.mocked(playMapFilm).mock.lastCall?.[2].returnFocus).toBe(poster);
  });

  it('plays the campaign`s film in its turn, a poster waiting behind it, and hands its failure on', async () => {
    const t = world();
    const played: { end?: () => void; signal?: AbortSignal } = {};
    const campaign = t.films.campaign(
      (signal) =>
        new Promise<void>((resolve) => {
          played.signal = signal;
          played.end = resolve;
        }),
    );
    await settled();
    t.films.book.play('f00d');
    await settled();
    expect(played.signal?.aborted).toBe(false);
    expect(t.films.book.missing('f00d'), 'the poster waits behind the campaign`s film').toBe(false);
    played.end?.();
    await campaign;
    await settled();
    expect(t.films.book.missing('f00d'), 'the poster`s film played after it').toBe(true);
    await expect(t.films.campaign(() => Promise.reject(new Error('no movie')))).rejects.toThrow('no movie');
  });
});
