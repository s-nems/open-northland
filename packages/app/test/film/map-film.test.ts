import type { MapFilmFiles } from '@open-northland/content/map-source/films';
import type { MapTextLanguage } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createFilmTurns, type MapFilmEnd, mapFilmSubtitles } from '../../src/film/map-film.js';

/** A film whose end the test calls, or which ends `aborted` when its turn is taken from it. */
function film(log: string[], name: string) {
  let end: (value: MapFilmEnd) => void = () => undefined;
  return {
    turn: (signal: AbortSignal): Promise<MapFilmEnd> => {
      log.push(`start ${name}`);
      return new Promise((resolve) => {
        end = resolve;
        signal.addEventListener('abort', () => resolve('aborted'));
      });
    },
    end: () => end('ended'),
  };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('film turns', () => {
  it('lets one film wait behind the playing one, a newer one taking its place', async () => {
    const log: string[] = [];
    const turns = createFilmTurns(new AbortController().signal);
    const [first, second, third] = [film(log, 'first'), film(log, 'second'), film(log, 'third')];
    const firstEnd = turns.next('rule', first.turn);
    const secondEnd = turns.next('rule', second.turn);
    const thirdEnd = turns.next('rule', third.turn);
    await settled();
    expect(await secondEnd).toBe('replaced');
    expect(log).toEqual(['start first']);
    first.end();
    expect(await firstEnd).toBe('ended');
    await settled();
    expect(log).toEqual(['start first', 'start third']);
    third.end();
    expect(await thirdEnd).toBe('ended');
  });

  it('ends the playing film for one that plays at once, the waiting one following it', async () => {
    const log: string[] = [];
    const turns = createFilmTurns(new AbortController().signal);
    const [rule, waiting, poster] = [film(log, 'rule'), film(log, 'waiting'), film(log, 'poster')];
    const ruleEnd = turns.next('rule', rule.turn);
    void turns.next('rule', waiting.turn);
    await settled();
    const posterEnd = turns.now('poster', poster.turn);
    expect(await ruleEnd).toBe('aborted');
    await settled();
    expect(log).toEqual(['start rule', 'start poster']);
    poster.end();
    expect(await posterEnd).toBe('ended');
    await settled();
    expect(log.at(-1)).toBe('start waiting');
  });

  it('tells whose film plays, and settles idle once neither one plays nor one waits', async () => {
    const log: string[] = [];
    const turns = createFilmTurns(new AbortController().signal);
    const [campaign, poster] = [film(log, 'campaign'), film(log, 'poster')];
    expect(turns.playing()).toBeNull();
    void turns.next('campaign', campaign.turn);
    void turns.next('poster', poster.turn);
    let idle = false;
    void turns.idle().then(() => {
      idle = true;
    });
    await settled();
    expect(turns.playing()).toBe('campaign');
    campaign.end();
    await settled();
    expect(turns.playing()).toBe('poster');
    expect(idle).toBe(false);
    poster.end();
    await settled();
    expect([turns.playing(), idle]).toEqual([null, true]);
  });

  it('ends every film with the world: the playing one aborts, the waiting one never starts', async () => {
    const log: string[] = [];
    const life = new AbortController();
    const turns = createFilmTurns(life.signal);
    const playing = turns.next('rule', film(log, 'playing').turn);
    const waiting = turns.next('poster', film(log, 'waiting').turn);
    await settled();
    life.abort();
    expect(await playing).toBe('aborted');
    expect(await waiting).toBe('aborted');
    await settled();
    expect(log).toEqual(['start playing']);
  });
});

describe('map film subtitles', () => {
  const files = (languages: readonly MapTextLanguage[]): MapFilmFiles => ({
    idAt: () => null,
    label: () => undefined,
    subtitleLanguages: () => languages,
    lacks: () => false,
    subtitles: async (_, language) => `WEBVTT\n\n00:00.000 --> 00:01.000\n${language}`,
    load: async () => null,
  });

  it('offers the tracks in the viewer`s reading order and reads each from the map', async () => {
    const subtitles = mapFilmSubtitles(files(['ger', 'eng', 'pol']), 'film', 'ita');
    expect(subtitles.tracks.map((track) => track.language)).toEqual(['eng', 'pol', 'ger']);
    expect(await subtitles.tracks[0]?.text(new AbortController().signal)).toContain('eng');
  });

  it('shows them from the start only in the viewer`s language or the one its readers fall back to first', () => {
    expect(mapFilmSubtitles(files(['eng']), 'film', 'chs').visible).toBe(true);
    expect(mapFilmSubtitles(files(['pol']), 'film', 'pol').visible).toBe(true);
    expect(mapFilmSubtitles(files(['eng']), 'film', 'pol').visible).toBe(false);
    expect(mapFilmSubtitles(files([]), 'film', 'eng').visible).toBe(false);
  });
});
