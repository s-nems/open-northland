import type { SubtitleTrack } from '@open-northland/client-shell/film/subtitles';
import { filmSoundSource } from '@open-northland/client-shell/page/sound-background';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { type AssetId, LANGUAGES, type Language } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { isPictureAsset } from '@open-northland/map-format';

/** One film of the map at a time in the game's film player, in a window over the editor. */
export interface FilmPreview {
  /** Plays film `id` under `title`, closing the one that plays; false when the session lacks its
   *  bytes. */
  play(id: AssetId, title: string): boolean;
  dispose(): void;
}

export interface FilmPreviewDeps {
  readonly model: MapModel;
  /** The HUD scale the window takes. */
  readonly scale: () => number;
  /** The language whose subtitles show first: the author's. */
  readonly language: () => Language;
}

/** The editor's settings do not change while a film plays in it. */
const SETTINGS = { current: readStoredSettings, onChange: () => undefined };

/** The player loads with the first film the author plays: the editor opens without it. */
export function createFilmPreview(deps: FilmPreviewDeps): FilmPreview {
  let playing: AbortController | null = null;
  const stop = (): void => {
    playing?.abort();
    playing = null;
  };
  return {
    play(id, title) {
      const { model } = deps;
      const film = model.meta.assets.find((asset) => asset.id === id);
      const file = model.assetFiles.get(id);
      if (film?.type !== 'video/webm' || file === undefined) return false;
      stop();
      const controller = new AbortController();
      playing = controller;
      const url = URL.createObjectURL(new Blob([file.bytes.slice()], { type: 'video/webm' }));
      const order = [deps.language(), model.meta.language, ...LANGUAGES];
      const tracks: SubtitleTrack[] = [...LANGUAGES]
        .sort((a, b) => order.indexOf(a) - order.indexOf(b))
        .flatMap((language) => {
          const held = film.subtitles?.[language];
          const vtt = held === undefined ? undefined : model.assetFiles.get(held);
          return vtt === undefined
            ? []
            : [{ language, text: async () => new TextDecoder().decode(vtt.bytes) }];
        });
      const poster = model.meta.assets.find((asset) => asset.id === film.poster);
      const ended = (): void => {
        URL.revokeObjectURL(url);
        if (playing === controller) playing = null;
      };
      import('@open-northland/client-shell/film/player')
        .then(({ playFilm }) =>
          controller.signal.aborted
            ? undefined
            : playFilm({
                source: { kind: 'file', url },
                host: { kind: 'page', scale: deps.scale() },
                size: 'window',
                title,
                ...(poster !== undefined && isPictureAsset(poster)
                  ? { picture: { width: poster.width, height: poster.height } }
                  : {}),
                subtitles: { tracks, visible: tracks.length > 0 },
                sound: filmSoundSource(SETTINGS),
                signal: controller.signal,
              }),
        )
        .then(ended, ended);
      return true;
    },
    dispose: stop,
  };
}
