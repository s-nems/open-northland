import { browserSaveStore } from '@open-northland/client-shell/runtime/save-load/store-browser';
import { missionTargetSearch } from '@open-northland/client-shell/target-search';
import { minimapUrl } from '@open-northland/content/map-source/files';
import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import { mapIdOfStem } from '@open-northland/map-format';
import { campaignMissionQuery } from '../../../campaign/launch.js';
import type { LaunchEntry } from '../../../launch.js';
import { flowRunner } from '../../../view/runtime/save-load/flow-runner.js';
import { formatPlayedFor, formatSavedDay } from '../../../view/runtime/save-load/list-model.js';
import { SCENE_TOKEN_PREFIX } from '../../../view/runtime/save-load/world-names.js';
import { readCampaignRules } from '../campaign/rules.js';
import { viewerStorage } from '../campaign/screen.js';
import { node } from '../dom.js';
import { lobbyRules } from '../lobby/model.js';
import { createSaveHandoff } from '../saves/handoff.js';
import { launchStoredSave } from '../saves/launch-save.js';
import { findLead, type Lead } from './lead.js';

interface CardText {
  readonly title: string;
  readonly name: string;
  readonly detail: string;
}

function cardText(lead: Lead, nowMs: number): CardText {
  const copy = messages();
  if (lead.kind === 'mission') {
    return {
      title: copy.campaign.title,
      name: lead.campaign,
      detail: formatMessage(copy.mainMenu.mission, { n: lead.number, title: lead.title }),
    };
  }
  const tag = bcp47Tag();
  const { savedAt, tick } = lead.slot;
  return {
    title: copy.mainMenu.continueGame,
    name: lead.world,
    detail: [
      ...(savedAt === null ? [] : [formatSavedDay(savedAt, nowMs, tag)]),
      ...(tick === null ? [] : [formatPlayedFor(tick, tag)]),
    ].join(' · '),
  };
}

/** The save's own picture, else the minimap of a shipped map; null for a scene. */
function pictureUrl(lead: Lead, signal: AbortSignal): string | null {
  if (lead.kind === 'mission') return minimapUrl(lead.mapId);
  const { thumbnail, mapId } = lead.slot;
  if (thumbnail !== null) {
    const url = URL.createObjectURL(thumbnail);
    signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true });
    return url;
  }
  return mapId === null || mapId.startsWith(SCENE_TOKEN_PREFIX) ? null : minimapUrl(mapIdOfStem(mapId));
}

/** The main screen's first action: the last game, or the campaign for a player without one. It keeps its
 *  place while the saves are read, and goes when there is nothing to offer. */
export function leadCard(launch: LaunchEntry, signal: AbortSignal): HTMLElement {
  const place = node('div', 'main-menu__lead-place');
  const card = node('button', 'main-menu__lead');
  card.type = 'button';
  card.disabled = true;
  // A screen reader hears no change inside a button.
  const spoken = node('p', 'main-menu__lead-spoken');
  spoken.setAttribute('role', 'status');
  place.append(card, spoken);
  const store = browserSaveStore();
  const storage = viewerStorage();

  const show = (lead: Lead): void => {
    const text = cardText(lead, Date.now());
    const picture = node('span', 'main-menu__lead-picture');
    const url = pictureUrl(lead, signal);
    if (url !== null) {
      const image = node('img');
      image.alt = '';
      image.addEventListener('error', () => image.remove());
      image.src = url;
      picture.append(image);
    }
    const detail = node('span', 'main-menu__lead-detail', text.detail);
    const words = node('span', 'main-menu__lead-words');
    words.append(
      node('span', 'main-menu__lead-title', text.title),
      node('span', 'main-menu__lead-name', text.name),
      detail,
    );
    card.append(picture, words);
    card.disabled = false;

    if (lead.kind === 'mission') {
      const { mapId, language } = lead;
      card.addEventListener('click', () => {
        const rules = lobbyRules(readCampaignRules(storage));
        launch(missionTargetSearch(campaignMissionQuery({ mapId, language, rules })));
      });
      return;
    }
    const copy = messages().saveList;
    const handOff = createSaveHandoff(launch, signal);
    const run = flowRunner((status) => {
      detail.textContent = status ?? text.detail;
      spoken.textContent = status ?? '';
      card.classList.toggle('is-refused', status !== null && status !== copy.loading);
    }, copy.actionFailed);
    card.addEventListener('click', () =>
      run((progress) => launchStoredSave(handOff, store, lead.slot.id, () => progress(copy.loading))),
    );
  };
  void findLead(store, storage).then((lead) => {
    if (signal.aborted) return;
    if (lead === null) place.remove();
    else show(lead);
  });
  return place;
}
