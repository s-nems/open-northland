import { foldMapModes, listedIn, type MapSelectItem } from '@open-northland/content/map-source/listing';
import { installedMapStore } from '@open-northland/content/map-source/store';
import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { localImportControls } from '../catalogue/local-import.js';
import { type CatalogueView, catalogueView, initialCatalogueMemory } from '../catalogue/view.js';
import { node, textButton } from '../dom.js';
import { claimableSeats, hasClaimableSeat } from '../lobby/roster-state.js';
import { mapModePanel } from '../lobby-controls/mode.js';
import { filterItems, type MapSelectMemory, ROOM_TABS } from '../map-select/model.js';
import { mapPicker } from '../map-select/picker.js';

/** The seats a map needs for two people to meet on it. */
const SEATS_FOR_TWO = 2;

interface MapPickOptions {
  readonly memory: MapSelectMemory;
  /** The switch between the maps and the saves, for the head of the list. */
  readonly sources: HTMLElement;
  /** The map or mode the room plays, which the list opens on. */
  readonly current: string | null;
  /** How many people have a seat in the room; 0 where nobody but the host is in it. */
  readonly seated: number;
  /** The chosen map, or the chosen mode of it. */
  readonly onChoose: (item: MapSelectItem) => void;
  readonly onBack: () => void;
}

/** A map a room can be made on: one the multiplayer list takes, with a seat for the room's creator, which
 *  the original's list does not look for. */
export function isRoomMap(item: MapSelectItem): boolean {
  return listedIn(item, 'multiplayer') && hasClaimableSeat(item.players);
}

/** The maps a new room may open on, best first: the one its creator last hosted, then as the list has
 *  them, those with seats for two before the rest. The game plays every one of them. */
export function openingMaps(maps: readonly MapSelectItem[], lastHosted: string | null): readonly string[] {
  const playable = maps.filter((map) => isRoomMap(map) && map.refused === undefined);
  const listed = filterItems(foldMapModes(playable), 'multiplayer', 'all', '');
  const ids = [
    ...playable.filter((map) => map.id === lastHosted),
    ...listed.filter((map) => claimableSeats(map.players) >= SEATS_FOR_TWO),
    ...listed,
  ].map((map) => map.id);
  return [...new Set(ids)];
}

/** What a change to `item` means for the people in the room: they get ready again, or some find no seat. */
function pickHint(item: MapSelectItem, seated: number): HTMLElement {
  const copy = messages().network;
  const missing = seated - claimableSeats(item.players);
  return missing > 0
    ? node(
        'p',
        'network-menu__hint is-warning',
        formatMessage(pluralForm(missing, copy.tooFewSeats, bcp47Tag()), { count: missing }),
      )
    : node('p', 'network-menu__hint', copy.readyAgain);
}

/** The New Game map list over the room, and the map catalogue in the list's place, since leaving the
 *  screen would drop the relay connection. A choice in either leads back to the room, and back without
 *  one from the catalogue to the list, from the list to the room. */
export function roomMapPick(options: MapPickOptions) {
  const copy = messages();
  const element = node('div', 'network-menu__pick');
  const head = node('div', 'main-menu__screen-head');
  const back = textButton('main-menu__back', `← ${copy.networkRoom.title}`, () => {
    if (!closeCatalogue()) options.onBack();
  });
  const title = node('h1', 'main-menu__screen-title', copy.network.chooseMap);
  const tools = node('div', 'main-menu__head-tools');
  /** The mode picked on the selected map; it goes with the selection. */
  let picked: { readonly base: string; readonly mode: MapSelectItem | null } | null = null;
  let listed = false;
  const picker = mapPicker({
    memory: options.memory,
    listing: 'multiplayer',
    tabs: ROOM_TABS,
    include: isRoomMap,
    primaryLabel: () => copy.network.pickMap,
    onPrimary: (item) => options.onChoose(picked?.mode ?? item),
    choices(item) {
      if (picked?.base !== item.id)
        picked = { base: item.id, mode: item.modes.find((mode) => mode.id === options.current) ?? null };
      const box = node('div');
      const modes = mapModePanel(item, picked.mode, (mode) => {
        picked = { base: item.id, mode };
        showHint(mode ?? item);
      });
      const showHint = (now: MapSelectItem): void =>
        box.replaceChildren(
          ...(modes === null ? [] : [modes]),
          ...(options.seated === 0 ? [] : [pickHint(now, options.seated)]),
        );
      showHint(picked.mode ?? item);
      return box;
    },
    onMaps(maps) {
      if (listed) return;
      listed = true;
      const current = maps.find((map) => [map, ...map.modes].some((item) => item.id === options.current));
      if (current !== undefined) picker.select(current.id);
      const row = picker.body.querySelector<HTMLElement>('.main-menu__map-row.is-selected');
      row?.scrollIntoView({ block: 'center' });
      // The arrow keys walk the list from the room's map at once; a player already elsewhere stays there.
      if (document.activeElement === back) row?.focus();
    },
  });
  const catalogueMemory = initialCatalogueMemory();
  catalogueMemory.query = { ...catalogueMemory.query, kind: 'multi' };
  let catalogue: CatalogueView | null = null;
  const openButton = textButton('main-menu__ghost catalogue__open', copy.mapCatalogue.open, openCatalogue);
  const importArea = node('div', 'network-menu__import');
  const store = installedMapStore();
  const imports =
    store === null
      ? null
      : localImportControls({
          store,
          target: element,
          enabled: () => catalogue === null,
          onBusyChange: (busy) => {
            openButton.disabled = busy;
          },
          manage: () => {
            catalogueMemory.tab = 'installed';
            openCatalogue();
          },
          changed: async (entryId) => {
            picker.reload();
            catalogueMemory.tab = 'installed';
            catalogueMemory.selectedId = entryId;
            openCatalogue();
          },
          campaignLoaded: async () => picker.reload(),
        });
  if (imports !== null) importArea.append(imports.root);

  /** True when the catalogue was open and the list stands in its place again. */
  function closeCatalogue(): boolean {
    imports?.closeMenu();
    if (catalogue === null) return false;
    catalogue.dispose();
    catalogue.tabs.remove();
    catalogue.count.remove();
    catalogue.body.remove();
    catalogue = null;
    title.textContent = copy.network.chooseMap;
    back.textContent = `← ${copy.networkRoom.title}`;
    openButton.hidden = false;
    options.sources.hidden = false;
    importArea.hidden = false;
    if (imports !== null) imports.pickers.hidden = false;
    picker.body.hidden = false;
    openButton.focus();
    return true;
  }
  function openCatalogue(): void {
    if (catalogue !== null) return;
    imports?.closeMenu();
    importArea.hidden = true;
    if (imports !== null) imports.pickers.hidden = true;
    catalogue = catalogueView({
      memory: catalogueMemory,
      purpose: 'choose',
      onPick: options.onChoose,
      onInstalledChanged: picker.reload,
    });
    title.textContent = copy.mapCatalogue.open;
    back.textContent = `← ${copy.network.chooseMap}`;
    openButton.hidden = true;
    options.sources.hidden = true;
    picker.body.hidden = true;
    tools.append(catalogue.count, catalogue.tabs);
    element.append(catalogue.body);
    back.focus();
  }
  tools.append(openButton);
  if (imports !== null) tools.append(imports.pickers);
  tools.append(options.sources);
  head.append(back, title, tools);
  element.append(head, importArea, picker.body);
  return {
    element,
    closeCatalogue,
    dispose(): void {
      catalogue?.dispose();
      imports?.dispose();
      picker.dispose();
    },
  };
}
