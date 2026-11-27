import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { OFFERED_NAME_CHARS } from '../stages/texts/map-tab.js';
import { SHELL_GLYPH } from './glyphs.js';
import { showStored, writeStored } from './stored-text.js';

/**
 * The top bar (UI.md "Shell"): „Moje mapy”, the stage tabs, the map's name as a field, the save
 * state, „Zagraj” and help. The way back to the game's menu sits behind „Moje mapy” and help, never on
 * the bar itself.
 */
export interface TopBar {
  readonly element: HTMLElement;
  readonly library: HTMLButtonElement;
  /** The save state, which `save-state.ts` fills and answers. */
  readonly save: HTMLButtonElement;
  readonly help: HTMLButtonElement;
  /** Shows the map's name, unless the field holds typing the author has not committed. */
  setMapName(name: string): void;
}

/**
 * The bar's parts; `rename` takes the name typed into the map's name field, which commits on Enter or
 * when it loses the keyboard, the same value as „Nazwa mapy” of Teksty i pliki. Esc puts the name
 * back and keeps the keyboard in the field.
 */
export function createTopBar(
  words: EditorMessages['shell'],
  tabs: HTMLElement,
  rename: (name: string) => void,
): TopBar {
  const bar = element('header', 'on-bar editor-top');
  const library = button('on-button on-button--rounded editor-top__library', GLYPH.grid);
  const libraryLabel = element('span', '');
  write(libraryLabel, words.library);
  library.append(libraryLabel);
  setTip(library, words.libraryTip);

  const map = element('div', 'editor-top__map');
  const name = quietTextField(element('input', 'editor-mapname'));
  name.type = 'text';
  name.maxLength = OFFERED_NAME_CHARS;
  name.setAttribute('aria-label', words.mapName);
  setTip(name, words.mapName);
  /** The name the map holds, which Esc and a refused name put back. */
  let stored = '';
  name.addEventListener('change', () => {
    rename(name.value);
    writeStored(name, stored);
  });
  name.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || name.value === stored) return;
    event.preventDefault();
    writeStored(name, stored);
    name.select();
  });
  map.append(name);

  const save = button('editor-top__save editor-save');

  // The way from the editor into a match is not built yet.
  const play = button('on-button on-button--primary on-button--rounded editor-top__play', SHELL_GLYPH.play);
  const playLabel = element('span', '');
  write(playLabel, words.play);
  play.append(playLabel);
  setDisabled(play, true);
  setTip(play, words.playWaits);

  const help = button('on-medallion editor-top__help', SHELL_GLYPH.help);
  help.setAttribute('aria-label', words.help);
  setTip(help, words.help);

  bar.append(library, tabs, map, save, play, help);
  return {
    element: bar,
    library,
    save,
    help,
    setMapName(text) {
      stored = text;
      showStored(name, text);
    },
  };
}
