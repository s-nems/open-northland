import { afterEach, describe, expect, it, vi } from 'vitest';
import { campaignFilm, movieSubtitles, subtitleFiles } from '../../src/campaign/film.js';

describe('subtitleFiles', () => {
  const urls = {
    eng: '/campaigns/x/films/eng/intro.srt',
    chs: '/campaigns/x/films/chs/intro.srt',
  };

  it('lists requested languages in preference order, once each', () => {
    expect(subtitleFiles(urls, ['eng', 'chs', 'eng'])).toEqual([
      { language: 'eng', url: urls.eng },
      { language: 'chs', url: urls.chs },
    ]);
  });
});

describe('subtitle defaults', () => {
  it('falls back to English if the preferred subtitles are missing', () => {
    expect(movieSubtitles({ eng: '/en.srt', pol: '/pl.srt' }, 'cht').tracks[0]?.language).toBe('eng');
  });
});

describe('campaignFilm', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('plays the shared picture beside its sound track at its own size, and reads subtitles from content', async () => {
    const fetched = vi.fn(async (_url: string) => new Response('1\n00:00:00,000 --> 00:00:01,000\nHi.\n'));
    vi.stubGlobal('fetch', fetched);
    const film = campaignFilm(
      {
        url: '/c/video/intro.webm',
        audio: '/c/eng/intro.webm',
        width: 640,
        height: 480,
        subtitles: { eng: '/en.srt' },
      },
      'eng',
    );
    expect(film.source).toMatchObject({ kind: 'tracks' });
    expect(film.source.kind === 'tracks' && film.source.picture.endsWith('/c/video/intro.webm')).toBe(true);
    expect(film.picture).toEqual({ width: 640, height: 480 });
    const track = film.subtitles?.tracks[0];
    expect(await track?.text(new AbortController().signal)).toContain('Hi.');
    expect(fetched).toHaveBeenCalledWith(expect.stringMatching(/\/en\.srt$/), expect.anything());
  });
});
