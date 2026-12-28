import { draftEntry, type EditorReturn } from '@open-northland/client-shell/address/editor-address';
import type { MusicSilencer } from '@open-northland/client-shell/film/sound';
import { targetSearch } from '@open-northland/client-shell/target-search';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { drawSessionSeed } from '@open-northland/world/game/match/session-url';
import type { LaunchEntry } from '../../../launch.js';
import { campaignTabBody } from '../campaign/screen.js';
import { node } from '../dom.js';
import { type LobbyMemory, listStartEntry, startLeadingBack, startsFromList } from '../lobby/model.js';
import type { MenuScreen, MountedScreen } from '../model.js';
import { screenHead } from '../screen-head.js';
import { type MapContentTab, type MapSelectMemory, singlePlayerTabs } from './model.js';
import { mapPicker } from './picker.js';
import { rankedPool } from './ranked-pool.js';

interface MapSelectOptions {
  readonly open: (screen: MenuScreen) => void;
  readonly memory: MapSelectMemory;
  readonly lobbies: LobbyMemory;
  readonly openLobby: (item: MapSelectItem) => void;
  readonly launch: LaunchEntry;
  readonly silenceMusic: MusicSilencer;
  /** The way back a start on the map it names leads: to the editor that opened the menu. */
  readonly back: EditorReturn | null;
}

/** A map several play goes on to its lobby; a single-player one, a lesson and a test scene start from the
 *  list. The Campaign tab swaps its own body in for the map list, under the same head. */
export function mapSelectScreen(options: MapSelectOptions): MountedScreen {
  const { open, memory, lobbies, openLobby, launch, silenceMusic, back } = options;
  const copy = messages().mainMenu;
  const select = copy.mapSelect;
  const section = node('section', 'main-menu__screen main-menu__map-select wide-screen');
  const head = screenHead('newGame', open);
  const tools = node('div', 'main-menu__head-tools');
  const picker = mapPicker({
    memory,
    onContent: (tab) => showContent(tab),
    listing: 'single',
    tabs: singlePlayerTabs(),
    rankedPool: () => rankedPool(),
    primaryLabel: (item) => {
      if (item.kind === 'scene') return select.run;
      if (item.tutorialStep !== undefined) return select.startLesson;
      return startsFromList(item) ? copy.lobby.start : select.next;
    },
    onPrimary: (item) => {
      // targetSearch carries the sticky menu params (lang, sound, ...).
      if (item.kind === 'scene') launch(targetSearch(`?scene=${encodeURIComponent(item.id)}`));
      else if (startsFromList(item)) {
        const params = new URLSearchParams(window.location.search);
        const entry = listStartEntry(item, lobbies, params, drawSessionSeed());
        launch(targetSearch(startLeadingBack(entry, item.id, back)));
      } else openLobby(item);
    },
    secondary: {
      label: copy.items.settings,
      offered: (item) => startsFromList(item) && item.tutorialStep === undefined,
      onPick: openLobby,
    },
    // Only a draft offers it: the editor opens on Sprawdzenie, its first row that blocks play marked.
    onEdit: (item) => launch(targetSearch(draftEntry(item.id))),
  });
  const catalogue = node('button', 'main-menu__map-select-catalogue', messages().mapCatalogue.open);
  catalogue.type = 'button';
  catalogue.addEventListener('click', () => open('catalogue'));
  tools.append(catalogue, picker.tabs);
  head.append(tools);
  section.append(head, picker.body);

  // The list body stays attached while hidden, so its map load still lands for the way back.
  let content: MountedScreen | null = null;
  function showContent(tab: MapContentTab | null): void {
    content?.dispose?.();
    content?.element.remove();
    content = tab === 'campaign' ? campaignTabBody(launch, silenceMusic) : null;
    picker.body.hidden = content !== null;
    if (content !== null) section.append(content.element);
  }
  showContent(memory.content);
  return {
    element: section,
    dispose: () => {
      content?.dispose?.();
      picker.dispose();
    },
  };
}
