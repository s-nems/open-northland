import { segControl } from '@open-northland/client-shell/settings/controls';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import type { MapSelectMemory } from '../map-select/model.js';
import type { RoomGame } from './creation.js';
import { roomMapPick } from './map-pick.js';
import { roomSavePick } from './save-pick.js';

type Source = RoomGame['kind'];

interface GamePickOptions {
  /** The search and the filters of the map list, which outlive the picker. */
  readonly memory: MapSelectMemory;
  /** What the room plays: its map or mode, and whether from a saved game. */
  readonly mapId: string | null;
  readonly fromSave: boolean;
  /** How many people have a seat in the room; 0 where nobody but the host is in it. */
  readonly seated: number;
  readonly onChoose: (game: RoomGame) => void;
  readonly onBack: () => void;
}

/** What a room can play, listed over it: the maps with the catalogue behind them, or the saved games, with
 *  a switch between the two in the head. It opens on what the room plays now. */
export function roomGamePick(options: GamePickOptions) {
  const copy = messages().network;
  const element = node('div', 'network-menu__game-pick');
  let shown: { readonly source: Source; readonly dispose: () => void } | null = null;
  let maps: ReturnType<typeof roomMapPick> | null = null;

  function sources(active: Source) {
    return segControl<Source>(
      [
        { id: 'map', label: copy.fromMap },
        { id: 'save', label: copy.fromSave },
      ],
      active,
      (next) => {
        if (next !== shown?.source) show(next);
      },
    ).root;
  }
  function show(source: Source): void {
    shown?.dispose();
    const { onBack } = options;
    if (source === 'map') {
      maps = roomMapPick({
        memory: options.memory,
        sources: sources(source),
        current: options.mapId,
        seated: options.seated,
        onChoose: (item) => options.onChoose({ kind: 'map', mapId: item.id }),
        onBack,
      });
      shown = { source, dispose: maps.dispose };
      element.replaceChildren(maps.element);
    } else {
      maps = null;
      const saves = roomSavePick({
        sources: sources(source),
        onChoose: (save) => options.onChoose({ kind: 'save', save }),
        onBack,
      });
      shown = { source, dispose: saves.dispose };
      element.replaceChildren(saves.element);
    }
    // The replaced list held the focus; on the page, Esc would read as menu navigation.
    element.querySelector<HTMLButtonElement>('.main-menu__back')?.focus();
  }
  return {
    element,
    /** Fills the lists; call once the element is on the page, which the lists load for. */
    open: () => show(options.fromSave ? 'save' : 'map'),
    /** One step back: true when the catalogue closed to the map list, false when only the room is left. */
    stepBack: () => maps?.closeCatalogue() === true,
    dispose(): void {
      shown?.dispose();
      element.remove();
    },
  };
}
