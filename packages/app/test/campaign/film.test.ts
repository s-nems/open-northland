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

  it('drops a language the film carries no subtitle for, an unknown language and an absent map', () => {
    expect(subtitleFiles({ eng: urls.eng }, ['eng', 'chs'])).toEqual([{ language: 'eng', url: urls.eng }]);
    expect(subtitleFiles(urls, [undefined, 'ger', 'chs'])).toEqual([{ language: 'chs', url: urls.chs }]);
    expect(subtitleFiles(undefined, ['eng', 'chs'])).toEqual([]);
  });
});

describe('subtitle defaults', () => {
  const urls = { eng: '/en.srt', pol: '/pl.srt', ger: '/de.srt', rus: '/ru.srt', chs: '/zh.srt' };
  it.each([
    ['eng', 'eng', false],
    ['rus', 'rus', true],
    ['cht', 'chs', true],
  ] as const)('defaults %s to %s with visibility %s', (ui, selected, visible) => {
    const result = movieSubtitles(urls, ui);
    expect(result.visible).toBe(visible);
    expect(result.tracks[0]?.language).toBe(selected);
  });
  it('shows Italian subtitles only where a film has them, since only unnarrated films do', () => {
    const subtitled = movieSubtitles({ ...urls, ita: '/it.srt' }, 'ita');
    expect(subtitled.visible).toBe(true);
    expect(subtitled.tracks[0]?.language).toBe('ita');
    expect(movieSubtitles(urls, 'ita').visible).toBe(false);
  });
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

  it('refuses a subtitle file the server does not have', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    const film = campaignFilm(
      { url: '/v.webm', audio: '/a.webm', width: 640, height: 480, subtitles: { eng: '/en.srt' } },
      'eng',
    );
    await expect(film.subtitles?.tracks[0]?.text(new AbortController().signal)).rejects.toThrow();
  });
});
