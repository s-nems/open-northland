import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { SHELL_GLYPH } from './glyphs.js';

/**
 * The top bar (UI.md "Shell"): „Moje mapy”, the stage tabs, the map's name, „Zagraj” and help. The
 * way back to the game's menu sits behind „Moje mapy” and help, never on the bar itself.
 */
export interface TopBar {
  readonly element: HTMLElement;
  readonly library: HTMLButtonElement;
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

  // Nothing saves a map yet, so there is nothing to play from here.
  const play = button('on-button on-button--primary on-button--rounded editor-top__play', SHELL_GLYPH.play);
  const playLabel = element('span', '');
  write(playLabel, words.play);
  play.append(playLabel);
  setDisabled(play, true);
  setTip(play, words.playWaits);

  const help = button('on-medallion editor-top__help', SHELL_GLYPH.help);
  help.setAttribute('aria-label', words.help);
  setTip(help, words.help);

  bar.append(library, tabs, map, play, help);
  return {
    element: bar,
    library,
    help,
    setMapName(text) {
      write(name, text);
    },
  };
}
