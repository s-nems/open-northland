import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import { missionTargetSearch } from '@open-northland/client-shell/target-search';
import { loadMapList } from '@open-northland/content/map/maps-index';
import { type MapSelectItem, mapItem } from '@open-northland/content/map-source/listing';
import type { Campaign, MapsIndexEntry, MapTextLanguage } from '@open-northland/data';
import { currentLocale, mapTextLanguage, messages } from '@open-northland/i18n';
import type { MapOptionChoices } from '@open-northland/lockstep';
import { createSystemConfirm, type SystemConfirmCopy } from '@open-northland/ui/confirm';
import { createHudPlane } from '@open-northland/ui/root';
import { initialMapOptions } from '@open-northland/world/game/match/map-options';
import { CAMPAIGN_ORE_YIELD } from '@open-northland/world/game/match/session-rules';
import { loadCampaigns } from '../../../campaign/catalog.js';
import { campaignMissionQuery, RECOMMENDED_CAMPAIGN_TRIBE } from '../../../campaign/launch.js';
import { campaignLanguage, campaignLogo, localizedText } from '../../../campaign/locale.js';
import { type MovieLabels, type MusicSilencer, playCampaignMovie } from '../../../campaign/movie.js';
import {
  type CampaignProgress,
  campaignProgressKey,
  canSkipCampaignStage,
  hasCampaignProgress,
  nextCampaignStage,
  readCampaignProgress,
  resetCampaignProgress,
  skipCampaignStage,
} from '../../../campaign/progress.js';
import { movieSubtitles } from '../../../campaign/subtitles.js';
import type { LaunchEntry } from '../../../launch.js';
import { node } from '../dom.js';
import { menuHudScale } from '../hud-scale.js';
import { lobbyRules } from '../lobby/model.js';
import { lobbyOptionsCard } from '../lobby/options-card.js';
import { mapOptionsPanel } from '../lobby-controls/map-options.js';
import type { MountedScreen } from '../model.js';
import { campaignMap } from './map.js';
import {
  campaignFilms,
  campaignResetQuestion,
  forgetRevealedRoutes,
  initialCampaign,
  launchTribe,
  readChosenCampaign,
  readRevealedRoutes,
  rememberChosenCampaign,
  rememberRevealedRoute,
  routeToReveal,
  unlockedStages,
} from './model.js';
import { readCampaignRules, rememberCampaignRules } from './rules.js';
import './screen.css';
import { contentUrl } from '@open-northland/content/url';
import { campaignTribeChoice } from './tribe-choice.js';

/** Window storage, or none where reading the accessor itself throws. */
function viewerStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** The URL parameter that opens one campaign's tab, next to `?menu=campaign`. */
const CAMPAIGN_PARAM = 'campaign';

type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Reads as no saved progress: the first stage alone. */
const NO_PROGRESS: ProgressStorage = { getItem: () => null, setItem: () => undefined };

/** Stands in for missing window storage, so a write fails the same way a blocked one does. */
const NO_STORAGE: ProgressStorage = {
  getItem: () => {
    throw new Error('Window storage is unavailable');
  },
  setItem: () => {
    throw new Error('Window storage is unavailable');
  },
};

/** The deep-linked campaign, read once and dropped from the address, so a remount keeps the viewer's choice. */
function takeRequestedCampaign(): string | null {
  const url = new URL(window.location.href);
  const requested = url.searchParams.get(CAMPAIGN_PARAM);
  if (requested === null) return null;
  url.searchParams.delete(CAMPAIGN_PARAM);
  replaceEntryUrl(url);
  return requested;
}

/** Where focus sat in the tab, by what it names rather than by node, so a re-render can put it back. */
type FocusPlace = { readonly selector: string; readonly index: number };

function focusPlace(section: HTMLElement): FocusPlace | undefined {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !section.contains(active)) return undefined;
  const mapId = active.dataset.mapId;
  if (mapId !== undefined) return { selector: `[data-map-id="${CSS.escape(mapId)}"]`, index: 0 };
  const name = active.classList.item(0);
  if (name === null) return undefined;
  const selector = `${active.tagName.toLowerCase()}.${CSS.escape(name)}`;
  return { selector, index: [...section.querySelectorAll(selector)].indexOf(active) };
}

function restoreFocus(section: HTMLElement, place: FocusPlace | undefined): void {
  if (place === undefined) return;
  section.querySelectorAll<HTMLElement>(place.selector)[place.index]?.focus();
}

/** The campaign's title artwork, or its localized title where there is none or it fails to load. */
function campaignTab(campaign: Campaign, language: MapTextLanguage): HTMLButtonElement {
  const title = localizedText(campaign.title, language);
  const button = node('button', 'campaign-screen__campaign');
  button.type = 'button';
  const text = (): HTMLElement => node('span', 'campaign-screen__campaign-title', title);
  const url = campaignLogo(campaign, language);
  if (url === undefined) {
    button.append(text());
    return button;
  }
  const logo = node('img', 'campaign-screen__campaign-logo');
  logo.alt = title;
  logo.src = contentUrl(url);
  logo.addEventListener('error', () => logo.replaceWith(text()), { once: true });
  button.append(logo);
  return button;
}

/** A question over the whole menu in the HUD's own confirm window; Esc and the shade decline. */
async function askInHud(copy: SystemConfirmCopy, signal: AbortSignal): Promise<boolean> {
  const backdrop = node('div', 'on-system-backdrop');
  const plane = createHudPlane(menuHudScale());
  plane.element.classList.add('on-system-plane');
  backdrop.append(plane.element);
  const confirm = createSystemConfirm(plane.element);
  const prior = document.activeElement;
  const inert = new Map<HTMLElement, boolean>();
  for (const child of document.body.children) {
    if (child instanceof HTMLElement) {
      inert.set(child, child.inert);
      child.inert = true;
    }
  }
  // Capture phase, so the menu does not also read Esc as back-navigation.
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    confirm.cancel();
  };
  window.addEventListener('keydown', onKey, true);
  signal.addEventListener('abort', confirm.cancel, { once: true });
  document.body.append(backdrop);
  try {
    return await confirm.open(copy);
  } finally {
    signal.removeEventListener('abort', confirm.cancel);
    window.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    for (const [element, was] of inert) element.inert = was;
    if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
  }
}

function movieLabels(): MovieLabels {
  const copy = messages().campaign;
  return {
    play: copy.play,
    skip: copy.skipMovie,
    failed: copy.movieFailed,
    seek: copy.seekMovie,
    subtitles: copy.subtitles,
    subtitlesOff: copy.subtitlesOff,
  };
}

/** The Campaign tab of New Game: shown in place of the map list, under the screen's own head. */
export function campaignTabBody(launch: LaunchEntry, silenceMusic: MusicSilencer): MountedScreen {
  const scope = new AbortController();
  const copy = messages().campaign;
  const storage = viewerStorage();
  const progressStorage: ProgressStorage = storage ?? NO_STORAGE;
  const section = node('div', 'campaign-screen');
  const tabs = node('div', 'campaign-screen__campaigns');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', copy.campaigns);
  const body = node('div', 'campaign-screen__body');
  const status = node('p', 'campaign-screen__status');
  status.setAttribute('role', 'status');
  section.append(tabs, body, status);

  let campaigns: readonly Campaign[] = [];
  let current: Campaign | undefined;
  let selected: string | undefined;
  let tribe: number = RECOMMENDED_CAMPAIGN_TRIBE;
  let busy = false;
  let asking = false;
  // One card for every campaign: the rules carry over from mission to mission.
  const rules = readCampaignRules(storage);
  const rulesCard = lobbyOptionsCard(rules, false, {
    entryOnly: true,
    standardOreYield: () => CAMPAIGN_ORE_YIELD,
    onChange: () => rememberCampaignRules(storage, rules),
  });
  // The selected mission's own options, which its map's index row lists, and what was picked per mission.
  let listed: readonly MapsIndexEntry[] = [];
  const picked = new Map<string, MapOptionChoices>();
  const missionOptions = mapOptionsPanel((choices) => {
    if (selected !== undefined) picked.set(selected, choices);
  });
  // One item per mission, so showing a mission again leaves its dropdowns as they stand.
  const items = new Map<string, MapSelectItem>();
  const optionsOf = (mapId: string | undefined): MapSelectItem | null => {
    const entry = listed.find(({ id }) => id === mapId);
    if (entry === undefined || current === undefined) return null;
    const item = items.get(entry.id) ?? mapItem(entry, campaignLanguage(current, currentLocale()));
    items.set(entry.id, item);
    return item;
  };
  const showOptions = (): void =>
    missionOptions.update(
      optionsOf(selected),
      selected === undefined ? undefined : picked.get(selected),
      busy,
    );

  const setBusy = (next: boolean): void => {
    busy = next;
    for (const button of section.querySelectorAll<HTMLButtonElement>('button')) button.disabled = next;
  };

  const renderTabs = (): void => {
    tabs.replaceChildren(
      ...campaigns.map((campaign) => {
        const tab = campaignTab(campaign, campaignLanguage(campaign, currentLocale()));
        tab.setAttribute('aria-pressed', String(campaign === current));
        tab.addEventListener('click', () => {
          if (campaign === current) return;
          rememberChosenCampaign(storage, campaign.id);
          selected = undefined;
          status.textContent = '';
          show(campaign);
          tabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
        });
        return tab;
      }),
    );
  };

  const show = (campaign: Campaign): void => {
    current = campaign;
    renderTabs();
    const language = campaignLanguage(campaign, currentLocale());
    let progress: CampaignProgress;
    let readable = true;
    try {
      progress = readCampaignProgress(campaign, progressStorage);
      if (status.textContent === copy.storageUnreadable) status.textContent = '';
    } catch {
      readable = false;
      progress = readCampaignProgress(campaign, NO_PROGRESS);
      status.textContent = copy.storageUnreadable;
    }
    const stages = unlockedStages(campaign, progress);
    if (!stages.some(({ stage }) => stage.mapId === selected)) selected = stages.at(-1)?.stage.mapId;
    const reveal = routeToReveal(stages, readRevealedRoutes(storage, campaign));
    if (reveal !== undefined) rememberRevealedRoute(storage, campaign, reveal);

    const map = campaignMap(campaign, stages, language, reveal, body, (mapId) => choose(mapId));
    const aside = node('div', 'campaign-screen__aside');
    const { intro, finale } = campaignFilms(campaign, language, progress);
    const films = [
      ...(intro === undefined ? [] : [{ label: copy.watchIntro, movie: intro }]),
      ...(finale === undefined ? [] : [{ label: copy.watchFinale, movie: finale }]),
    ];
    if (films.length > 0) {
      const row = node('div', 'campaign-screen__films');
      for (const { label, movie } of films) {
        const button = node('button', 'campaign-screen__film', label);
        button.type = 'button';
        button.addEventListener('click', () => {
          if (busy || asking) return;
          setBusy(true);
          const subtitles = movieSubtitles(movie.subtitles, mapTextLanguage(currentLocale()));
          void playCampaignMovie(movie, movieLabels(), scope.signal, silenceMusic, subtitles).then(() => {
            if (scope.signal.aborted) return;
            setBusy(false);
            start.disabled = selected === undefined;
          });
        });
        row.append(button);
      }
      aside.append(row);
    }
    const side = node('aside', 'campaign-screen__side');
    const heading = node('h2', 'campaign-screen__side-title', copy.missions);
    heading.id = 'campaign-screen-missions';
    const list = node('ol', 'campaign-screen__missions');
    list.setAttribute('aria-labelledby', heading.id);
    const rows = stages.map(({ stage, number }) => {
      const row = node('button', 'campaign-screen__mission');
      row.type = 'button';
      row.dataset.mapId = stage.mapId;
      row.append(
        node('span', 'campaign-screen__mission-number', String(number)),
        node('span', 'campaign-screen__mission-title', localizedText(stage.title, language)),
      );
      row.addEventListener('click', () => choose(stage.mapId));
      const item = node('li');
      item.append(row);
      list.append(item);
      return { mapId: stage.mapId, row };
    });

    const tribeChoice = campaignTribeChoice(tribe, (next) => {
      tribe = next;
    });

    const start = node('button', 'main-menu__primary campaign-screen__start', copy.start);
    start.type = 'button';
    // The menu holds every screen while the mission loads and gives input back if the load fails.
    start.addEventListener('click', () => {
      const mapId = selected;
      if (mapId === undefined || busy || asking) return;
      const chosen = launchTribe(tribe);
      const options = initialMapOptions(optionsOf(mapId)?.options ?? [], picked.get(mapId));
      launch(
        missionTargetSearch(
          campaignMissionQuery({
            mapId,
            language,
            rules: lobbyRules(rules),
            ...(chosen === undefined ? {} : { tribe: chosen }),
            ...(options === undefined ? {} : { options }),
          }),
        ),
      );
    });

    side.append(heading, list, missionOptions.root, rulesCard.element, start);
    aside.append(side);
    const mapColumn = node('div', 'campaign-screen__map-column');
    mapColumn.append(map.root, tribeChoice.root);
    const asideFoot = node('div', 'campaign-screen__aside-foot');

    if (readable && hasCampaignProgress(campaign, progress)) {
      const reset = node('button', 'campaign-screen__reset', copy.reset);
      reset.type = 'button';
      reset.addEventListener('click', () => {
        if (busy || asking) return;
        asking = true;
        void askInHud(
          campaignResetQuestion(copy, localizedText(campaign.title, language)),
          scope.signal,
        ).then((accepted) => {
          asking = false;
          if (!accepted || scope.signal.aborted) return;
          try {
            resetCampaignProgress(campaign, progressStorage);
          } catch {
            status.textContent = copy.storage;
            return;
          }
          forgetRevealedRoutes(storage, campaign);
          status.textContent = '';
          selected = undefined;
          show(campaign);
          body.querySelector<HTMLElement>('.campaign-screen__mission[aria-pressed="true"]')?.focus();
        });
      });
      asideFoot.append(reset);
    }

    if (readable && canSkipCampaignStage(campaign, progress)) {
      const skip = node('button', 'campaign-screen__skip', copy.skip);
      skip.type = 'button';
      skip.addEventListener('click', () => {
        if (busy || asking) return;
        asking = true;
        void askInHud(
          {
            title: copy.skip,
            message: copy.confirm,
            cancel: copy.cancel,
            confirm: copy.unlock,
          },
          scope.signal,
        ).then((accepted) => {
          asking = false;
          if (!accepted || scope.signal.aborted) return;
          let next: string | undefined;
          try {
            next = nextCampaignStage(campaign, readCampaignProgress(campaign, progressStorage));
            skipCampaignStage(campaign, progressStorage);
          } catch {
            status.textContent = copy.storage;
            return;
          }
          status.textContent = '';
          if (next !== undefined) selected = next;
          show(campaign);
          body.querySelector<HTMLElement>('.campaign-screen__mission[aria-pressed="true"]')?.focus();
        });
      });
      asideFoot.append(skip);
    }

    // Scrolls the list alone, so a long campaign keeps the chosen row in sight without moving the screen.
    const keepInView = (item: HTMLElement): void => {
      const bottom = item.offsetTop + item.offsetHeight;
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    };
    const choose = (mapId: string): void => {
      selected = mapId;
      map.select(mapId);
      for (const { mapId: id, row } of rows) {
        row.setAttribute('aria-pressed', String(id === mapId));
        if (id === mapId && row.parentElement !== null) keepInView(row.parentElement);
      }
      start.disabled = busy;
      showOptions();
    };
    aside.append(asideFoot);
    const stage = node('div', 'campaign-screen__stage');
    stage.append(mapColumn, aside);
    body.replaceChildren(stage);
    if (selected !== undefined) choose(selected);
    else start.disabled = true;
  };

  void loadMapList().then((maps) => {
    if (scope.signal.aborted) return;
    listed = maps;
    showOptions();
  });
  void loadCampaigns()
    .then((loaded) => {
      if (scope.signal.aborted) return;
      campaigns = loaded;
      const requested = takeRequestedCampaign();
      const campaign = initialCampaign(campaigns, requested, readChosenCampaign(storage));
      if (campaign === undefined) {
        status.textContent = copy.empty;
        return;
      }
      if (campaign.id === requested) rememberChosenCampaign(storage, campaign.id);
      show(campaign);
    })
    .catch(() => {
      if (!scope.signal.aborted) status.textContent = copy.empty;
    });
  window.addEventListener(
    'storage',
    (event) => {
      if (current === undefined || busy || asking) return;
      // A null key is another tab clearing all of this site's storage.
      if (event.key !== null && event.key !== campaignProgressKey(current)) return;
      const place = focusPlace(section);
      show(current);
      restoreFocus(section, place);
    },
    { signal: scope.signal },
  );
  return {
    element: section,
    dispose: () => {
      scope.abort();
      rulesCard.dispose();
    },
  };
}
