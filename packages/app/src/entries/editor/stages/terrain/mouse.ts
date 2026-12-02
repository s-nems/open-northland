import { NO_TINT, type RoadMode } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { LARGER_KEY, SMALLER_KEY } from '../../shell/keys.js';
import type { ToolHint, ToolMouse } from '../../shell/status/mouse-line.js';
import { liftOf, roadModeOf, type TerrainOptions } from './options.js';
import type { RegionTool } from './region/region-tool.js';
import { TOOL_PICKS } from './tools.js';

/** The keys the mouse line names, as the keyboard prints them. */
const ALT_KEY = 'Alt';
const ESC_KEY = 'Esc';

/** What the tool `options` hold does with the mouse, as the status bar says it; `region` is „Zaznacz”, and
 *  `tintHere` the tint of the vertex under the pointer, null off the map. */
export function toolMouse(
  words: EditorMessages['terrain'],
  options: TerrainOptions,
  region: Pick<RegionTool, 'mode' | 'selected'>,
  tintHere: () => number | null,
): ToolMouse {
  const { tool } = options;
  if (tool === 'pointer') return { left: words.tools.pointer.mouse, keys: [] };
  const brushSize: ToolHint = {
    inputs: [{ key: SMALLER_KEY }, { joint: '/' }, { key: LARGER_KEY }],
    does: tool === 'road' ? words.mouse.roadWidth : words.mouse.brushSize,
  };
  if (tool === 'road') {
    const does = (mode: RoadMode): string =>
      mode === 'lay' ? words.tools.road.mouse : words.mouse.removeRoad;
    return {
      left: does(roadModeOf(options, 'main')),
      right: does(roadModeOf(options, 'opposite')),
      keys: [brushSize],
    };
  }
  if (tool === 'weather') {
    const onArea: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.onArea };
    const cancel: ToolHint = {
      inputs: [{ key: words.mouse.rightButton }, { joint: '/' }, { key: ESC_KEY }],
      does: words.mouse.cancels,
    };
    return { left: words.tools.weather.mouse, keys: [onArea, cancel] };
  }
  if (tool === 'select') {
    const mode = region.mode();
    const back =
      mode === 'paste'
        ? words.mouse.endPaste
        : mode === 'move'
          ? words.mouse.cancelMove
          : region.selected()
            ? words.mouse.deselect
            : null;
    const left =
      mode === 'paste' ? words.mouse.paste : mode === 'move' ? words.mouse.drop : words.tools.select.mouse;
    const keys: ToolHint[] =
      back === null
        ? []
        : [{ inputs: [{ key: words.mouse.rightButton }, { joint: '/' }, { key: ESC_KEY }], does: back }];
    return { left, keys };
  }
  if (tool === 'fix') {
    const drop: ToolHint = {
      inputs: [{ key: words.mouse.rightButton }, { joint: '/' }, { key: ESC_KEY }],
      does: words.mouse.dropCell,
    };
    return { left: words.tools.fix.mouse, keys: [drop] };
  }
  const picks = TOOL_PICKS[tool];
  const pick: ToolHint = {
    inputs: [{ key: ALT_KEY }, { joint: '+' }, { mouse: 'left' }],
    does:
      picks === 'ground'
        ? words.mouse.pickGround
        : picks === 'tint'
          ? words.mouse.pickTint
          : words.mouse.pickHeight,
  };
  if (tool === 'height')
    return {
      left: words.lift.mouse[liftOf(options, 'main')],
      right: words.lift.mouse[liftOf(options, 'opposite')],
      keys: [pick, brushSize],
    };
  // „Bez barwy” takes a tint off, or says the cell under the pointer has none.
  const left =
    tool === 'tint' && options.tint === NO_TINT
      ? tintHere() === NO_TINT
        ? words.mouse.noTintHere
        : words.mouse.untint
      : words.tools[tool].mouse;
  return { left, keys: [pick, brushSize] };
}
