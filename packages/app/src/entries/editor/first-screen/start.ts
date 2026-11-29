import { type PictureColour, pictureLegend } from '@open-northland/editor/terrain';
import type { ContentIr } from '../../../content/ir/rows.js';
import { buildGroundPatternIndex } from '../../../content/map/terrain.js';
import { loadMapSources } from '../../../content/map-source/index.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, compareLabels, currentLocale, mapTextLanguage } from '../../../i18n/index.js';
import { type GroundSwatch, loadGroundSwatches } from '../view/ground-swatches.js';
import { groundRulesOf } from '../view/scene.js';
import { type GameMapRow, gameMapRows } from './game-map-rows.js';
import { openGameMapsDialog } from './game-maps-dialog.js';
import { openNewMapDialog } from './new-map-dialog.js';
import { NEW_MAP_GROUNDS, type NewMapRequest } from './request.js';
import './first-screen.css';

/** The two ways to a map that is not the author's own yet, as the first screen and „Moje mapy” open
 *  them. */
export interface StartDialogs {
  /** „Nowa mapa”: `create` takes what the author chose. */
  newMap(create: (request: NewMapRequest) => void): void;
  /** „Otwórz kopię mapy z gry”: `open` takes the id of the map chosen. */
  gameMaps(open: (mapId: string) => void): void;
  /** The game's maps as the copy dialog lists them; null where none could be read. */
  rows(): Promise<readonly GameMapRow[] | null>;
}

export interface StartDialogsDeps {
  readonly words: EditorMessages;
  /** The interface scale of the plane the dialogs open over. */
  readonly scale: () => number;
  readonly ir: ContentIr;
}

/** What gives the keyboard back to the control that opened a dialog, once the dialog closed and left it
 *  nowhere; a control under another open dialog cannot take it. */
function keyboardBack(): () => void {
  const opener = document.activeElement;
  return () => {
    const at = document.activeElement;
    if ((at === null || at === document.body) && opener instanceof HTMLElement) opener.focus();
  };
}

/** The dialogs of `deps`, each reading what it shows once, when it first opens. */
export function createStartDialogs(deps: StartDialogsDeps): StartDialogs {
  let swatches: Promise<ReadonlyMap<string, GroundSwatch>> | null = null;
  let pictureSwatches: Promise<ReadonlyMap<string, GroundSwatch>> | null = null;
  let legend: readonly PictureColour[] | null = null;
  let rows: Promise<readonly GameMapRow[] | null> | null = null;
  /** The swatches of the grounds `grounds` names. */
  const swatchesOf = (grounds: readonly string[]): Promise<ReadonlyMap<string, GroundSwatch>> => {
    const rules = groundRulesOf(deps.ir);
    const patterns = buildGroundPatternIndex(deps.ir);
    return loadGroundSwatches(
      { ...rules, materials: rules.materials.filter((material) => grounds.includes(material.name)) },
      { groundFor: (name) => patterns.get(name) },
    );
  };
  const listed = (): Promise<readonly GameMapRow[] | null> =>
    loadMapSources().then(
      (sources) => gameMapRows(sources, mapTextLanguage(currentLocale()), compareLabels(bcp47Tag())),
      () => null,
    );
  const start: StartDialogs = {
    newMap(create) {
      swatches ??= swatchesOf(NEW_MAP_GROUNDS);
      legend ??= pictureLegend(groundRulesOf(deps.ir));
      const shown = legend;
      openNewMapDialog({
        words: deps.words,
        scale: deps.scale(),
        swatches,
        picture: {
          legend: shown,
          swatches: () => (pictureSwatches ??= swatchesOf(shown.map((row) => row.material))),
        },
        create,
        closed: keyboardBack(),
      });
    },
    gameMaps(open) {
      openGameMapsDialog({
        words: deps.words,
        scale: deps.scale(),
        rows: start.rows(),
        open,
        closed: keyboardBack(),
      });
    },
    rows() {
      rows ??= listed();
      return rows;
    },
  };
  return start;
}
