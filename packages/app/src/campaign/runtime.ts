import type { Campaign, CampaignMovie, MapTextLanguage } from '@open-northland/data';
import type { SimEvent, WorldSnapshot } from '@open-northland/sim';
import { campaignMovieLanguage, campaignMovies } from './locale.js';
import {
  completeCampaign,
  grantCampaignMaps,
  isFinalCampaignStage,
  opensByWinning,
  passCampaignStage,
} from './progress.js';

type Grant = { readonly campaignId: number; readonly mapId: number };
type SavedCampaign = { readonly unlockedMaps: readonly Grant[]; readonly video: number | undefined };

/** The two ways out of a failed progress write: write the same batch again, or drop it and play on. */
export interface CampaignFailureRecovery {
  readonly retry: () => void;
  readonly continueWithoutSaving: () => void;
}

export interface CampaignRuntimeDeps {
  readonly campaign?: Campaign;
  /** The running mission's text language, which picks the films. */
  readonly language: MapTextLanguage;
  /** The running world as `worldTokenOf` names it; a local win on the campaign's last stage
   *  completes the campaign, one on any stage of a campaign that opens by winning opens the next, and a
   *  sub-map's world, named apart from its map, is never a stage. */
  readonly worldToken?: string;
  readonly localPlayer: number;
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>;
  /** `handover`: a script video's tick stopped the clock under a running game, which `resume` lets run on. */
  readonly pause: (handover: boolean) => void;
  readonly resume: () => void;
  /** Plays a script video and identifies its audio language; the caller owns the current UI locale. */
  readonly play: (movie: CampaignMovie | undefined, audioLanguage?: MapTextLanguage) => Promise<void>;
  /** Ends the map after its video; whether the world stays, for a player who may play on in it. */
  readonly exit: () => boolean;
  readonly failed: (recovery: CampaignFailureRecovery) => void;
  readonly signal: AbortSignal;
}

/**
 * All grants and a passed stage persist before any handover. A failed write keeps the exact batch for
 * retry, or drops it when the player continues without saving.
 */
export function createCampaignRuntime(deps: CampaignRuntimeDeps): {
  restore(snapshot: WorldSnapshot): void;
  events(events: readonly SimEvent[], proceed: (events: readonly SimEvent[]) => void): void;
  isPending(): boolean;
} {
  let pending = false;
  const queued: { events: readonly SimEvent[]; proceed: (events: readonly SimEvent[]) => void }[] = [];
  const { campaign, worldToken } = deps;
  /** Whether a win here moves the campaign on. */
  const counts =
    campaign !== undefined &&
    (isFinalCampaignStage(campaign, worldToken) ||
      (opensByWinning(campaign) && campaign.stages.some((stage) => stage.mapId === worldToken)));
  const passes = (events: readonly SimEvent[]): boolean =>
    counts && events.some((event) => event.kind === 'playerWon' && event.player === deps.localPlayer);
  const persist = (grants: readonly Grant[], passed: boolean): void => {
    if (campaign === undefined) return;
    if (grants.length > 0) grantCampaignMaps(campaign, grants, deps.storage);
    if (!passed || worldToken === undefined) return;
    if (opensByWinning(campaign)) passCampaignStage(campaign, worldToken, deps.storage);
    else completeCampaign(campaign, deps.storage);
  };
  /** Lets the game go on with the events that started the handover, then with those that waited on it. */
  const goOn = (proceed: () => void): void => {
    pending = false;
    deps.resume();
    proceed();
    while (!pending && queued.length > 0) {
      const next = queued.shift();
      if (next !== undefined) handle(next.events, next.proceed);
    }
  };
  const finishMovie = (save: boolean, proceed: () => void): void => {
    if (deps.signal.aborted) return;
    if (save) {
      try {
        persist(
          queued.flatMap(({ events }) => events.filter((event) => event.kind === 'missionCampaignUnlock')),
          queued.some(({ events }) => passes(events)),
        );
      } catch {
        deps.failed({
          retry: () => finishMovie(true, proceed),
          continueWithoutSaving: () => finishMovie(false, proceed),
        });
        return;
      }
    }
    // The result window holds the clock before the video lets go of it.
    if (deps.exit()) goOn(proceed);
    else queued.length = 0;
  };
  const run = (
    grants: readonly Grant[],
    passed: boolean,
    video: number | undefined,
    proceed: () => void,
  ): void => {
    if (deps.signal.aborted) return;
    const recovery: CampaignFailureRecovery = {
      retry: () => attempt(true),
      continueWithoutSaving: () => attempt(false),
    };
    const attempt = (save: boolean): void => {
      if (deps.signal.aborted) return;
      if (save) {
        try {
          persist(grants, passed);
        } catch {
          pending = true;
          deps.pause(video !== undefined);
          deps.failed(recovery);
          return;
        }
      }
      if (video === undefined) {
        goOn(proceed);
        return;
      }
      pending = true;
      deps.pause(true);
      // End the frame before mounting media or disposing the world on completion.
      queueMicrotask(() => {
        if (deps.signal.aborted) return;
        const movie =
          deps.campaign === undefined
            ? undefined
            : campaignMovies(deps.campaign, deps.language).videos.find((movie) => movie.sequence === video);
        const audioLanguage =
          deps.campaign === undefined ? undefined : campaignMovieLanguage(deps.campaign, deps.language);
        void deps.play(movie, audioLanguage).then(
          () => finishMovie(true, proceed),
          () => {
            if (deps.signal.aborted) return;
            deps.failed({
              retry: recovery.retry,
              continueWithoutSaving: () => finishMovie(false, proceed),
            });
          },
        );
      });
    };
    attempt(true);
  };
  const handle = (events: readonly SimEvent[], proceed: (events: readonly SimEvent[]) => void): void => {
    if (deps.signal.aborted) return;
    if (pending) {
      queued.push({ events: [...events], proceed });
      return;
    }
    const grants: Grant[] = [];
    let video: number | undefined;
    for (const event of events) {
      if (event.kind === 'missionCampaignUnlock') grants.push(event);
      if (event.kind === 'missionVideo') video = event.sequence;
    }
    const passed = passes(events);
    if (grants.length === 0 && !passed && video === undefined) {
      proceed(events);
      return;
    }
    const retained = [...events];
    run(grants, passed, video, () => proceed(retained));
  };

  return {
    restore(snapshot) {
      // A one-off restore read, not a frame scan. Component state is validated by the save reader.
      const saved = snapshot.entities.find((entity) => entity.components.MissionCampaign !== undefined)
        ?.components.MissionCampaign as SavedCampaign | undefined;
      if (saved !== undefined) run(saved.unlockedMaps, false, saved.video, () => undefined);
    },
    events: handle,
    isPending: () => pending,
  };
}
