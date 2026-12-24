import type { SaveSlotInfo } from '@open-northland/client-shell/runtime/save-load/store';
import { apiBaseUrl, playableMapSources } from '@open-northland/content/map-source/index';
import { type MapSelectItem, mapSourceItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button } from '@open-northland/ui/parts/dom';
import { pickSaveFile } from '../../../view/runtime/save-load/file-access.js';
import { node } from '../dom.js';
import { menuSavesPanel } from '../saves/panel.js';
import { isRoomMap } from './map-pick.js';
import type { RoomSave } from './save.js';

/** The saves a room can start from: those on a map a room can be made on. A save taken alone on a
 *  multiplayer map restores into a room as a relayed game's does, seated from its launch search. Map ids
 *  match without case, as the map registry finds them. */
function roomSaves(slots: readonly SaveSlotInfo[], maps: readonly MapSelectItem[]): readonly SaveSlotInfo[] {
  const roomMaps = new Set(maps.filter(isRoomMap).map((map) => map.id.toLowerCase()));
  return slots.filter((slot) => slot.mapId !== null && roomMaps.has(slot.mapId.toLowerCase()));
}

async function playableMaps(): Promise<readonly MapSelectItem[]> {
  const api = apiBaseUrl();
  return (await playableMapSources()).map((source) => mapSourceItem(source, api));
}

interface SavePickOptions {
  /** The switch between the maps and the saves, for the head of the list. */
  readonly sources: HTMLElement;
  readonly onChoose: (save: RoomSave) => void;
  readonly onBack: () => void;
}

/** The stored saves on multiplayer maps, shown over the room: with a choice or without one the way leads
 *  back to it. */
export function roomSavePick(options: SavePickOptions) {
  const copy = messages().network;
  const element = node('div', 'network-menu__pick');
  const head = node('div', 'main-menu__screen-head');
  const back = node('button', 'main-menu__back', `← ${messages().networkRoom.title}`);
  back.type = 'button';
  back.addEventListener('click', options.onBack);
  const tools = node('div', 'main-menu__head-tools');
  tools.append(options.sources);
  head.append(back, node('h1', 'main-menu__screen-title', copy.chooseSave), tools);

  const choose = button('on-button on-button--primary', GLYPH.next);
  choose.append(copy.choose);
  choose.disabled = true;
  const fromFile = button('on-button', GLYPH.upload);
  fromFile.append(copy.file);
  const panel = menuSavesPanel({
    offered: async (slots) => roomSaves(slots, await playableMaps()),
    emptyHint: copy.noSavesHint,
    onSelect: (slot) => {
      choose.disabled = slot === null;
    },
    onActivate: (slot) => options.onChoose({ kind: 'slot', id: slot.id }),
  });
  panel.leading.append(fromFile);
  panel.actions.append(choose);
  choose.addEventListener('click', () => {
    const slot = panel.browser.sheet.selected();
    if (slot !== null) options.onChoose({ kind: 'slot', id: slot.id });
  });
  fromFile.addEventListener('click', () =>
    panel.run(async () => {
      const picked = await pickSaveFile();
      if (picked !== null) options.onChoose({ kind: 'file', bytes: picked.raw });
      return null;
    }),
  );
  element.append(head, panel.element);

  void panel.refresh();
  return { element, dispose: panel.dispose };
}
