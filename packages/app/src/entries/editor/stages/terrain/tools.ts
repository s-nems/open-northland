/** The Terrain stage's tools; the grid shows them in the order of `TOOL_ROWS`. */
export const TOOL_IDS = [
  'pointer',
  'ground',
  'water',
  'tint',
  'road',
  'select',
  'fix',
  'height',
  'smooth',
  'noise',
  'level',
  'weather',
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** The tools that paint with the brush of cells. */
export const BRUSH_TOOLS = ['ground', 'water', 'tint', 'height', 'smooth', 'noise', 'level'] as const;
export type BrushToolId = (typeof BRUSH_TOOLS)[number];

export function isBrushTool(tool: ToolId): tool is BrushToolId {
  return (BRUSH_TOOLS as readonly ToolId[]).includes(tool);
}

export type ToolGroupId = 'painting' | 'region' | 'fixes' | 'relief' | 'weather';

/** The grid's rows, each of whole groups, so no group wraps; the pointer, which paints nothing, opens
 *  the first row under no group's name. The grid is this many tools wide. */
export const TOOL_COLUMNS = 6;
export const TOOL_ROWS: readonly (readonly {
  readonly group: ToolGroupId | null;
  readonly tools: readonly ToolId[];
}[])[] = [
  [
    { group: null, tools: ['pointer'] },
    { group: 'painting', tools: ['ground', 'water', 'tint', 'road'] },
    { group: 'region', tools: ['select'] },
  ],
  [
    { group: 'fixes', tools: ['fix'] },
    { group: 'relief', tools: ['height', 'smooth', 'noise', 'level'] },
    { group: 'weather', tools: ['weather'] },
  ],
];

/** Each tool's letter, as the key types it. */
export const TOOL_LETTERS: Readonly<Record<ToolId, string>> = {
  pointer: 'q',
  ground: 'b',
  water: 'w',
  tint: 'c',
  road: 'a',
  select: 's',
  fix: 'h',
  height: 'r',
  smooth: 'g',
  noise: 'n',
  level: 't',
  weather: 'k',
};

/** What Alt + click takes from the map for a brush: the ground the painting tools
 *  paint, the tint „Barwa” paints, and for the relief tools the height „Ustaw wysokość” sets. */
export const TOOL_PICKS: Readonly<Record<BrushToolId, 'ground' | 'tint' | 'height'>> = {
  ground: 'ground',
  water: 'ground',
  tint: 'tint',
  height: 'height',
  smooth: 'height',
  noise: 'height',
  level: 'height',
};

/** The tools whose every stamp adds to the one before, so a held pointer repeats them. */
export const ADDING_TOOLS: ReadonlySet<BrushToolId> = new Set(['height', 'smooth', 'noise']);

/** A held adding tool stamps again this long after its last stamp: ten stamps a second, so the
 *  lowest strength lifts the centre 50 units a second, slow enough to stop on a height. An editor
 *  design value. */
export const STAMP_REPEAT_MS = 100;
