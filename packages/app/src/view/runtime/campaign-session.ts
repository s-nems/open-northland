import { playFilm } from '@open-northland/client-shell/film/player';
import type { MusicSilencer } from '@open-northland/client-shell/film/sound';
import { filmSoundSource } from '@open-northland/client-shell/page/sound-background';
import type { Campaign } from '@open-northland/data';
import { currentLocale, mapTextLanguage } from '@open-northland/i18n';
import { campaignFailureDialog } from '../../campaign/failure-dialog.js';
import { campaignFilm } from '../../campaign/film.js';
import { campaignLanguage, localizedText } from '../../campaign/locale.js';
import { createCampaignRuntime } from '../../campaign/runtime.js';
import type { ScriptFilms } from '../script/films.js';
import type { GameSettingsRuntime } from './game-settings.js';
import type { PauseHolds } from './pause-holds.js';

const PAUSE_HOLDER_CAMPAIGN = 'campaign';

/** The campaign's part in a local game: the progress its script unlocks and the films it plays over the
 *  HUD plane, on every map that carries campaign lines, a campaign's own or not. */
export function createCampaignSession(deps: {
  readonly campaign: Campaign | undefined;
  /** The world, a sub-map apart from its map: no sub-map is a campaign stage. */
  readonly worldToken: string | null;
  readonly localPlayer: number;
  readonly plane: HTMLElement;
  readonly pauses: PauseHolds;
  readonly films: ScriptFilms;
  /** The live settings a film's sound follows, once they mount. */
  readonly settings: Promise<GameSettingsRuntime>;
  readonly silenceMusic: MusicSilencer | undefined;
  /** Ends the map after its film; whether the player may play on in this world. */
  readonly exit: () => boolean;
  readonly signal: AbortSignal;
}): ReturnType<typeof createCampaignRuntime> {
  const { campaign, worldToken, plane, pauses, films, silenceMusic, signal } = deps;
  return createCampaignRuntime({
    ...(campaign === undefined ? {} : { campaign }),
    language:
      campaign === undefined ? mapTextLanguage(currentLocale()) : campaignLanguage(campaign, currentLocale()),
    ...(worldToken === null ? {} : { worldToken }),
    localPlayer: deps.localPlayer,
    storage: {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
    },
    pause: (handover) =>
      handover ? pauses.holdStopped(PAUSE_HOLDER_CAMPAIGN) : pauses.hold(PAUSE_HOLDER_CAMPAIGN),
    resume: () => pauses.release(PAUSE_HOLDER_CAMPAIGN),
    play: async (movie) => {
      if (movie === undefined) return;
      const language = mapTextLanguage(currentLocale());
      const settings = await deps.settings;
      // In its turn among the map's films, so no two play at once.
      await films.campaign((filmSignal) =>
        playFilm({
          ...campaignFilm(movie, language),
          host: { kind: 'hud', plane },
          size: 'full',
          ...(campaign === undefined ? {} : { title: localizedText(campaign.title, language) }),
          sound: filmSoundSource(settings),
          ...(silenceMusic === undefined ? {} : { silenceMusic }),
          signal: filmSignal,
        }),
      );
    },
    exit: deps.exit,
    failed: (recovery) => campaignFailureDialog(plane, recovery, signal),
    signal,
  });
}
