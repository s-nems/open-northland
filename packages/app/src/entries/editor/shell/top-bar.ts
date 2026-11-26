import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { SHELL_GLYPH } from './glyphs.js';

/**
 * The top bar (UI.md "Shell"): „Moje mapy”, the stage tabs, the map's name, the save state, „Zagraj”
 * and help. The
 * way back to the game's menu sits behind „Moje mapy” and help, never on the bar itself.
 */
export interface TopBar {
  readonly element: HTMLElement;
  readonly library: HTMLButtonElement;
  /** The save state, which `save-state.ts` fills and answers. */
  readonly save: HTMLButtonElement;
  readonly help: HTMLButtonElement;
  setMapName(name: string): void;
}

export function createTopBar(words: EditorMessages['shell'], tabs: HTMLElement): TopBar {
  const bar = element('header', 'on-bar editor-top');
  const library = button('on-button on-button--rounded editor-top__library', GLYPH.grid);
  const libraryLabel = element('span', '');
  write(libraryLabel, words.library);
  library.append(libraryLabel);
  setTip(library, words.libraryTip);

  const map = element('div', 'editor-top__map');
  const name = element('span', 'editor-mapname');
  setTip(name, words.mapName);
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
      write(name, text);
    },
  };
}
