/** The Terrain stage's tools this grid shows, in the order of their groups (UI.md "Teren"). */
export const TOOL_IDS = ['ground', 'water', 'select', 'fix', 'raise', 'lower', 'smooth', 'level'] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** The tools that paint with the brush. */
export const BRUSH_TOOLS = ['ground', 'water', 'raise', 'lower', 'smooth', 'level'] as const;
export type BrushToolId = (typeof BRUSH_TOOLS)[number];

export function isBrushTool(tool: ToolId): tool is BrushToolId {
  return (BRUSH_TOOLS as readonly ToolId[]).includes(tool);
}

export type ToolGroupId = 'painting' | 'region' | 'fixes' | 'relief';

/** The grid's rows, each of whole groups, so no group wraps. The grid is this many tools wide. */
export const TOOL_COLUMNS = 6;
export const TOOL_ROWS: readonly (readonly {
  readonly group: ToolGroupId;
  readonly tools: readonly ToolId[];
}[])[] = [
  [
    { group: 'painting', tools: ['ground', 'water'] },
    { group: 'region', tools: ['select'] },
    { group: 'fixes', tools: ['fix'] },
  ],
  [{ group: 'relief', tools: ['raise', 'lower', 'smooth', 'level'] }],
];

/** Each tool's letter (UI.md "Teren"), as the key types it. */
export const TOOL_LETTERS: Readonly<Record<ToolId, string>> = {
  ground: 'b',
  water: 'w',
  select: 's',
  fix: 'h',
  raise: 'r',
  lower: 'f',
  smooth: 'g',
  level: 't',
};

/** What Alt + click takes from the map for a tool (UI.md "Mouse"): the ground the painting tools
 *  paint, and for the relief tools the height „Ustaw wysokość” sets. */
export const TOOL_PICKS: Readonly<Record<BrushToolId, 'ground' | 'height'>> = {
  ground: 'ground',
  water: 'ground',
  raise: 'height',
  lower: 'height',
  smooth: 'height',
  level: 'height',
};

/** The tools whose every stamp adds to the one before, so a held pointer repeats them. */
export const ADDING_TOOLS: ReadonlySet<BrushToolId> = new Set(['raise', 'lower', 'smooth']);

/** A held adding tool stamps again this long after its last stamp: ten stamps a second, so the
 *  lowest strength lifts the centre 50 units a second, slow enough to stop on a height. An editor
 *  design value. */
export const STAMP_REPEAT_MS = 100;
