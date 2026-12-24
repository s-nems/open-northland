import { editorReturnEntry, editorReturnOf } from '@open-northland/client-shell/address/editor-address';
import type { EnterEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { targetSearch } from '@open-northland/client-shell/target-search';
import type { Campaign } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import { menuSearch, RANKED_MATCH_PARAM } from '@open-northland/platform/url-params';
import type { SaveGame } from '@open-northland/sim';
import type { ReplayOffer } from '../../../hud/dom/match-result.js';
import { type RestartSubMission, replayPlan, startReplay } from '../sub-missions.js';
import type { WorldExit } from './exit.js';

/** The ways out of a running game its menus and its script offer. */
export interface WaysOut {
  toMenu(): void;
  /** To the menu as the script ends the game: with nobody to press it again, it waits for a way out
   *  under way to fall through. */
  endOfScript(): void;
  /** Back to the editor the match was started from; null for a match of any other start. */
  readonly toEditor: (() => void) | null;
  /** The match over again; null for a world that cannot start afresh. */
  readonly replay: ReplayOffer | null;
}

export function createWaysOut(deps: {
  readonly exit: WorldExit;
  readonly params: URLSearchParams;
  /** A room's match leads neither back to an editor nor over again. */
  readonly sharedClock: boolean;
  readonly campaign: Campaign | undefined;
  readonly parentSave: SaveGame | undefined;
  readonly restartSubMission: RestartSubMission | undefined;
  /** Hands the document to the entry a search names; it always gets there. */
  readonly enter: EnterEntry;
  /** A relayed session's own way to the menu, taken once the view is gone; absent, the menu is an entry
   *  like any other. */
  readonly onReturnToMenu: (() => void) | undefined;
  /** The ranked match whose recording is watched, by id: the menu opens on its page. */
  readonly replayedMatch: string | undefined;
  readonly destroy: () => void;
}): WaysOut {
  const { exit, params, sharedClock, campaign, enter, onReturnToMenu, replayedMatch, destroy } = deps;
  const enterMenu = async (): Promise<void> => {
    const search = new URLSearchParams(menuSearch());
    if (campaign !== undefined) {
      search.set('menu', 'campaign');
      search.set('campaign', campaign.id);
    }
    if (replayedMatch !== undefined) {
      search.set('menu', 'multiplayer');
      search.set(RANKED_MATCH_PARAM, replayedMatch);
    }
    enter(`?${search}`);
  };
  const giveRoomUp = async (returnToMenu: () => void): Promise<void> => {
    try {
      destroy();
    } finally {
      // A part of the view that fails to let go must not keep the player in a room already left.
      returnToMenu();
    }
  };
  const editorReturn = sharedClock ? null : editorReturnOf(params);
  const plan = sharedClock ? null : replayPlan(params, deps.parentSave, deps.restartSubMission);
  /** Whether the way was free to take. */
  const leaveForMenu = (): boolean => {
    const leaving = exit.leave(
      () => undefined,
      onReturnToMenu === undefined ? enterMenu : () => giveRoomUp(onReturnToMenu),
    );
    leaving?.catch((error: unknown) => diag.warn('boot', `leaving for the menu failed: ${String(error)}`));
    return leaving !== null;
  };
  const endOfScript = (): void => {
    if (!leaveForMenu()) exit.onFree(endOfScript);
  };
  return {
    toMenu: () => void leaveForMenu(),
    endOfScript,
    toEditor:
      editorReturn === null
        ? null
        : () =>
            void exit.leave(
              () => targetSearch(editorReturnEntry(editorReturn)),
              async (search) => enter(search),
            ),
    replay: plan === null ? null : { scope: plan.scope, start: () => startReplay(plan, exit, enter) },
  };
}
