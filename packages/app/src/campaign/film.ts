import type { FilmSpec } from '@open-northland/client-shell/film/player';
import type { FilmSubtitles } from '@open-northland/client-shell/film/subtitles';
import { contentFetch, contentUrl } from '@open-northland/content/url';
import { type CampaignMovie, LANGUAGES, type MapTextLanguage } from '@open-northland/data';

/** A subtitle file of a campaign film, by the language it displays. */
export interface SubtitleFile {
  readonly language: MapTextLanguage;
  readonly url: string;
}

/** A campaign film for the player: the shared silent picture beside its language's sound track. */
export function campaignFilm(
  movie: CampaignMovie,
  uiLanguage: MapTextLanguage,
): Pick<FilmSpec, 'source' | 'picture' | 'subtitles'> {
  return {
    source: { kind: 'tracks', picture: contentUrl(movie.url), sound: contentUrl(movie.audio) },
    picture: { width: movie.width, height: movie.height },
    subtitles: movieSubtitles(movie.subtitles, uiLanguage),
  };
}

/** Narrated UI languages start with captions off; Chinese and Russian start with captions on. Italian
 *  subtitles exist only for films without Italian narration, so an Italian track starts on. */
export function movieSubtitles(
  subtitles: Partial<Record<MapTextLanguage, string>> | undefined,
  uiLanguage: MapTextLanguage,
): FilmSubtitles {
  const files = subtitleFiles(subtitles, [uiLanguage === 'cht' ? 'chs' : uiLanguage, 'eng', ...LANGUAGES]);
  return {
    tracks: files.map(({ language, url }) => ({
      language,
      text: async (signal) => {
        const response = await contentFetch(url, { signal });
        if (!response.ok) throw new Error(`subtitles ${url}: ${response.status}`);
        return response.text();
      },
    })),
    visible:
      uiLanguage === 'rus' ||
      uiLanguage === 'chs' ||
      uiLanguage === 'cht' ||
      (uiLanguage === 'ita' && subtitles?.ita !== undefined),
  };
}

/** Available files in preference order, omitting missing and duplicate languages. */
export function subtitleFiles(
  subtitles: Partial<Record<MapTextLanguage, string>> | undefined,
  languages: readonly (MapTextLanguage | undefined)[],
): SubtitleFile[] {
  const files: SubtitleFile[] = [];
  for (const language of languages) {
    if (language === undefined) continue;
    const url = subtitles?.[language];
    if (url === undefined) continue;
    if (files.some((file) => file.language === language)) continue;
    files.push({ language, url });
  }
  return files;
}
