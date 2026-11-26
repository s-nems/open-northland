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

/** What Alt + click takes from the map for a tool (UI.md "Mouse"): what the tool paints. */
export const TOOL_PICKS: Readonly<Record<BrushToolId, 'ground' | 'height' | null>> = {
  ground: 'ground',
  water: 'ground',
  raise: null,
  lower: null,
  smooth: null,
  level: 'height',
};
