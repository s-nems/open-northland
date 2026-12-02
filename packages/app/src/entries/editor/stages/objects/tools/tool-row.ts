import { button, element, setAttribute, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import { BRUSH_LETTER, SINGLE_LETTER, TOOLS, type ToolId } from './keys.js';

/** The row of the stage's tools, one tile each. */
export interface ToolRow {
  readonly element: HTMLElement;
  /** Show `tool` pressed. */
  show(tool: ToolId): void;
  /** Hand the keyboard to `tool`'s tile. */
  focus(tool: ToolId): void;
}

export function createToolRow(words: EditorMessages, choose: (id: ToolId) => void): ToolRow {
  const own = words.objects.tools;
  const toolRow = element('div', 'editor-objects__tools');
  toolRow.setAttribute('role', 'toolbar');
  toolRow.setAttribute('aria-label', own.label);
  const toolTiles = TOOLS.map(({ id, key }) => {
    const tile = button('on-button editor-objects__tool');
    const icon = element('span', 'editor-objects__art');
    icon.setAttribute('aria-hidden', 'true');
    // The pointer shows as the cursor it gives back, the other tools by their letters.
    if (id === 'pointer') icon.innerHTML = SHELL_GLYPH.pointer;
    else write(icon, key);
    const label = element('span', '');
    write(label, own[id]);
    tile.append(icon, label);
    const keys =
      id === 'place'
        ? formatMessage(own.placeKeys, {
            single: SINGLE_LETTER.toUpperCase(),
            brush: BRUSH_LETTER.toUpperCase(),
          })
        : formatMessage(id === 'pointer' ? own.pointerKeys : own.key, { key });
    setTip(tile, joinSentences(words.shell, [own[`${id}Tip`], keys]));
    tile.addEventListener('click', () => choose(id));
    return { id, tile };
  });
  toolRow.append(...toolTiles.map(({ tile }) => tile));
  const toolRoving = rovingGrid(toolRow, (): GridLines => [toolTiles.map(({ tile }) => tile)]);
  return {
    element: toolRow,
    show(tool) {
      for (const { id, tile } of toolTiles) setAttribute(tile, 'aria-pressed', String(id === tool));
      toolRoving.rest();
    },
    focus(tool) {
      toolTiles.find(({ id }) => id === tool)?.tile.focus({ preventScroll: true });
    },
  };
}
