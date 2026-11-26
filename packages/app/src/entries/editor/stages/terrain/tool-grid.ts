import { button, element, setAttribute, setDisabled, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { TOOL_GLYPH } from './glyphs.js';
import {
  isUsableTool,
  TOOL_COLUMNS,
  TOOL_IDS,
  TOOL_LETTERS,
  TOOL_ROWS,
  type ToolId,
  type UsableToolId,
} from './tools.js';

const FIRST_KEY = 'Home';
const LAST_KEY = 'End';

export interface ToolGrid {
  readonly element: HTMLElement;
  /** Light the tile of `tool`. */
  show(tool: UsableToolId): void;
  /** Hand the keyboard to the tile of `tool`. */
  focus(tool: UsableToolId): void;
}

/**
 * The stage's tools (UI.md "Teren"): tiles six to a row under the names of their groups, one tab stop
 * walked with the arrows, Home and End. A tool that is not built shows with a dashed edge, takes no
 * press and says so in its tooltip.
 */
export function createToolGrid(
  words: EditorMessages['terrain'],
  onPick: (tool: UsableToolId) => void,
): ToolGrid {
  const grid = element('div', 'editor-tools');
  grid.setAttribute('role', 'toolbar');
  grid.setAttribute('aria-label', words.toolGrid);
  const tiles = new Map<ToolId, HTMLButtonElement>();
  const lines: ToolId[][] = [];
  for (const row of TOOL_ROWS) {
    const labels = element('div', 'editor-tools__row');
    const line = element('div', 'editor-tools__row');
    const ids: ToolId[] = [];
    for (const { group, tools } of row) {
      const label = element('h3', 'editor-tools__group');
      label.style.gridColumn = `span ${tools.length}`;
      write(label, words.groups[group]);
      labels.append(label);
      for (const id of tools) {
        const tile = button('editor-tool', TOOL_GLYPH[id]);
        const name = element('span', '');
        write(name, words.tools[id].name);
        tile.append(name);
        tile.dataset.tool = id;
        const key = TOOL_LETTERS[id].toUpperCase();
        if (isUsableTool(id)) {
          setTip(tile, formatMessage(words.toolTip, { tip: words.tools[id].tip, key }));
          tile.addEventListener('click', () => onPick(id));
        } else {
          setDisabled(tile, true);
          setTip(tile, formatMessage(words.toolWaits, { tip: words.tools[id].tip }));
        }
        tiles.set(id, tile);
        ids.push(id);
        line.append(tile);
      }
    }
    lines.push(ids);
    grid.append(labels, line);
  }
  grid.style.setProperty('--editor-tool-columns', String(TOOL_COLUMNS));

  const placeOf = (tool: ToolId): GridPlace | null => {
    for (const [line, ids] of lines.entries()) {
      const column = ids.indexOf(tool);
      if (column >= 0) return { line, column };
    }
    return null;
  };
  // A tile the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(grid);
  grid.addEventListener('keydown', (event) => {
    const focused = event.target instanceof HTMLElement ? event.target.dataset.tool : undefined;
    const tool = TOOL_IDS.find((id) => id === focused);
    const at = tool === undefined ? null : placeOf(tool);
    if (at === null || !keyboardFocused(event)) return;
    // Home and End go to the first and the last tool of the grid, the arrows to a neighbour.
    const next =
      event.key === FIRST_KEY
        ? { line: 0, column: 0 }
        : event.key === LAST_KEY
          ? { line: lines.length - 1, column: (lines[lines.length - 1]?.length ?? 1) - 1 }
          : gridWalk(
              event,
              at,
              lines.map((ids) => ids.length),
            );
    const walked = next === null ? undefined : lines[next.line]?.[next.column];
    const tile = walked === undefined ? undefined : tiles.get(walked);
    if (tile === undefined) return;
    event.preventDefault();
    for (const other of tiles.values()) other.tabIndex = other === tile ? 0 : -1;
    tile.focus();
  });

  return {
    element: grid,
    show(tool) {
      for (const [id, tile] of tiles) {
        setAttribute(tile, 'aria-pressed', String(id === tool));
        // The keyboard enters the grid at the chosen tool, unless it already walks the grid.
        if (!grid.contains(document.activeElement)) tile.tabIndex = id === tool ? 0 : -1;
      }
    },
    focus(tool) {
      const tile = tiles.get(tool);
      if (tile === undefined) return;
      for (const other of tiles.values()) other.tabIndex = other === tile ? 0 : -1;
      tile.focus();
    },
  };
}
