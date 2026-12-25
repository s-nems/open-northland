import { OFFERED_NAME_CHARS } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { showStored, writeStored } from '../../controls/stored-text.js';
import { TOAST_MS } from '../../controls/toast.js';
import type { EditorMessages } from '../../i18n/index.js';
import { SHELL_GLYPH } from '../glyphs.js';
import { typedMapName } from '../map-text.js';

/**
 * The top bar: „Moje mapy”, the stage tabs, the map's name as a field with its versions button, the
 * menu of the map's maps, the save state, the AI agent switch, the converter, „Zagraj”, help and, at its
 * right end, the editor's menu. The way back to the game's menu sits behind „Moje mapy”, help and the
 * menu, never on the bar itself. A frame too narrow for the words shows the save state and the AI switch
 * as their signs alone and „Zagraj” without its glyph (`shell.css`).
 */
export interface TopBar {
  readonly element: HTMLElement;
  readonly library: HTMLButtonElement;
  /** The versions button beside the map's name, which `versions-button.ts` fills, and its label. */
  readonly versions: HTMLButtonElement;
  readonly versionsLabel: HTMLElement;
  /** The menu of the map's maps, which `sub-maps/menu.ts` fills and answers. */
  readonly scope: HTMLButtonElement;
  /** The save state, which `save-state.ts` fills and answers. */
  readonly save: HTMLButtonElement;
  /** The AI agent switch, which `agent-panel/panel.ts` fills and answers. */
  readonly agent: HTMLButtonElement;
  /** The converter panel's button between the AI switch and „Zagraj”. */
  readonly converter: HTMLButtonElement;
  /** Whether the converter panel is open, shown on its button. */
  setConverterActive(active: boolean): void;
  /** „Zagraj”, which `play.ts` answers. */
  readonly play: HTMLButtonElement;
  readonly help: HTMLButtonElement;
  /** The editor's menu: settings, help and the way out. */
  readonly menu: HTMLButtonElement;
  /** Shows the map's name, unless the field holds typing the author has not committed. */
  setMapName(name: string): void;
}

/**
 * The bar's parts; `rename` takes the name typed into the map's name field, which commits on Enter or
 * when it loses the keyboard, the same value as „Nazwa mapy” of Teksty i pliki. Esc puts the name
 * back and keeps the keyboard in the field; an empty name is refused and the name stays.
 */
export function createTopBar(
  messages: EditorMessages,
  tabs: HTMLElement,
  rename: (name: string) => void,
): TopBar {
  const words = messages.shell;
  const converterWords = messages.converter;
  const bar = element('header', 'on-bar editor-top');
  const library = button('on-button on-button--rounded editor-top__library', GLYPH.grid);
  const libraryLabel = element('span', '');
  write(libraryLabel, words.library);
  library.append(libraryLabel);
  // A frame narrower than the editor's least window shows the glyph alone.
  library.setAttribute('aria-label', words.library);
  setTip(library, words.libraryTip);

  const map = element('div', 'editor-top__map');
  // What the field refuses, said beside it: an empty name, and the limit once the name reaches it.
  const refusal = element('span', 'editor-mapname__refusal');
  refusal.setAttribute('role', 'status');
  setHidden(refusal, true);
  let refusalTimer: ReturnType<typeof setTimeout> | null = null;
  const refuse = (text: string | null): void => {
    if (refusalTimer !== null) clearTimeout(refusalTimer);
    // It stands as long as a toast.
    refusalTimer = text === null ? null : setTimeout(() => refuse(null), TOAST_MS);
    setHidden(refusal, text === null);
    if (text !== null) write(refusal, text);
  };
  const name = quietTextField(element('input', 'editor-mapname'));
  name.type = 'text';
  name.maxLength = OFFERED_NAME_CHARS;
  name.setAttribute('aria-label', words.mapName);
  setTip(name, words.mapName);
  /** The name the map holds, which Esc and a refused name put back. */
  let stored = '';
  name.addEventListener('input', () =>
    refuse(
      name.value.length >= OFFERED_NAME_CHARS
        ? formatMessage(words.mapNameLimit, { count: OFFERED_NAME_CHARS })
        : null,
    ),
  );
  name.addEventListener('change', () => {
    const typed = typedMapName(name.value);
    if (typed === '') refuse(words.mapNameEmpty);
    else rename(typed);
    writeStored(name, stored);
  });
  name.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || name.value === stored) return;
    event.preventDefault();
    writeStored(name, stored);
    name.select();
  });
  const versions = button('editor-top__versions editor-versions-button', SHELL_GLYPH.history);
  const versionsLabel = element('span', 'editor-versions-button__label');
  versions.append(versionsLabel);
  setHidden(versions, true);
  map.append(name, versions, refusal);
  const scope = button('editor-top__scope editor-scope');

  const save = button('editor-top__save editor-save');
  const agent = button('editor-top__agent editor-agent');
  const converter = button('editor-top__converter');
  write(converter, converterWords.title);
  setTip(converter, converterWords.tip);
  setAttribute(converter, 'aria-pressed', 'false');

  const play = button('on-button on-button--primary on-button--rounded editor-top__play', SHELL_GLYPH.play);
  const playLabel = element('span', '');
  write(playLabel, words.play.label);
  play.append(playLabel);
  setTip(play, words.play.tip);

  const help = button('on-medallion editor-top__help', SHELL_GLYPH.help);
  help.setAttribute('aria-label', words.help);
  setTip(help, words.help);

  const menu = button('on-medallion editor-top__menu', SHELL_GLYPH.gear);
  menu.setAttribute('aria-label', words.menu.open);
  setTip(menu, words.menu.open);

  bar.append(library, tabs, map, scope, save, agent, converter, play, help, menu);
  return {
    element: bar,
    library,
    versions,
    versionsLabel,
    scope,
    save,
    agent,
    converter,
    setConverterActive(active) {
      setAttribute(converter, 'aria-pressed', String(active));
    },
    play,
    help,
    menu,
    setMapName(text) {
      stored = text;
      showStored(name, text);
    },
  };
}
