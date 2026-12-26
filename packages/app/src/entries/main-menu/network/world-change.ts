import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { mapModePanel } from '../lobby-controls/mode.js';
import { initialMapSelectMemory } from '../map-select/model.js';
import { roomMapPick } from './map-pick.js';
import { type RoomSave, roomSavePick } from './save-pick.js';

/** The world a creator picked to replace a room's map: a map id or a saved game. */
export type WorldChangeChoice =
  | { readonly kind: 'map'; readonly mapId: string }
  | { readonly kind: 'save'; readonly save: RoomSave };

interface WorldChangePickOptions {
  readonly onChoose: (choice: WorldChangeChoice) => void;
  /** Closes the whole picker and returns to the room. */
  readonly onBack: () => void;
}

/** The map and save lists opened from a room to replace its world; the mode stage picks a map mode. */
export function worldChangePick(options: WorldChangePickOptions) {
  const copy = messages().network;
  const memory = initialMapSelectMemory('all');
  let current: 'map' | 'save' | 'mode' | null = null;

  const mapElement = roomMapPick({
    memory,
    onChoose(item) {
      if (item.modes.length === 0) {
        options.onChoose({ kind: 'map', mapId: item.id });
        return;
      }
      showModes(item);
    },
    onBack: options.onBack,
    onMaps: () => undefined,
    alternate: { label: copy.fromSave, action: showSave },
  });
  const saveElement = roomSavePick({
    onChoose: (save) => options.onChoose({ kind: 'save', save }),
    onBack: options.onBack,
    onSaves: () => undefined,
    alternate: { label: copy.fromMap, action: showMap },
  });

  const modeElement = node('div', 'network-menu__pick');
  modeElement.hidden = true;
  const modeHead = node('div', 'main-menu__screen-head');
  const modeBack = node('button', 'main-menu__back', `← ${copy.chooseMap}`);
  modeBack.type = 'button';
  modeBack.addEventListener('click', showMap);
  const modeTitle = node('h1', 'main-menu__screen-title');
  modeHead.append(modeBack, modeTitle);
  const modeBody = node('div', 'network-menu__import');
  const confirm = node('button', 'main-menu__primary', copy.choose);
  confirm.type = 'button';
  modeElement.append(modeHead, modeBody, confirm);
  let modeBase: MapSelectItem | null = null;
  let chosenMode: MapSelectItem | null = null;
  confirm.addEventListener('click', () => {
    if (modeBase !== null) options.onChoose({ kind: 'map', mapId: (chosenMode ?? modeBase).id });
  });

  function showModes(item: MapSelectItem): void {
    modeBase = item;
    chosenMode = null;
    modeTitle.textContent = item.title;
    const panel = mapModePanel(item, null, (next) => {
      chosenMode = next;
    });
    modeBody.replaceChildren(...(panel === null ? [] : [panel]));
    show('mode');
  }

  function show(next: 'map' | 'save' | 'mode' | null): void {
    current = next;
    if (next !== 'map') mapElement.closeCatalogue();
    mapElement.element.hidden = next !== 'map';
    saveElement.element.hidden = next !== 'save';
    modeElement.hidden = next !== 'mode';
    if (next === 'map') mapElement.element.querySelector<HTMLButtonElement>('button')?.focus();
    else if (next === 'save') saveElement.focus();
    else if (next === 'mode') modeBack.focus();
  }

  function showMap(): void {
    show('map');
  }
  function showSave(): void {
    show('save');
  }

  return {
    elements: [mapElement.element, saveElement.element, modeElement],
    showMap,
    /** True when a list was open and is now closed. */
    close(): boolean {
      if (current === null) return false;
      mapElement.closeCatalogue();
      show(null);
      return true;
    },
    dispose(): void {
      mapElement.dispose();
      saveElement.dispose();
    },
  };
}
