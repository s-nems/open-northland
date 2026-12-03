import { z } from 'zod';
import { openCall, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { NodeArg, nodeOf, parseArgs } from '../reads/args.js';
import { answered } from '../reads/reply.js';
import type { AgentSession } from '../session/index.js';
import type { AgentTool } from '../tools/index.js';
import { AnchorArg, resolveAnchor } from './anchors.js';
import { areaText, aroundRegion, boxRegion, onMapBox, type Region } from './area.js';
import { GRID_COLUMNS, GRID_LABEL_EVERY, GRID_ROWS, gridText } from './grid.js';
import { pointText } from './point.js';
import { nodeText, terrainView } from './view.js';

export const READ_TERRAIN_NAME = 'read_terrain';

/** The widest around a read takes, in hexes: a grid of it still shows each block of a few nodes. */
export const MAX_AROUND = 120;

export const ReadTerrainArgs = z.strictObject({
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  at: NodeArg.optional(),
  box: z.strictObject({ from: NodeArg, to: NodeArg }).optional(),
  around: z.strictObject({ near: AnchorArg, distance: z.number().int().min(0).max(MAX_AROUND) }).optional(),
  grid: z.boolean().optional(),
});

export const READ_TERRAIN_DESCRIPTION = [
  "Shows the ground of one scope, read-only: what a node or an area is, who and what stands there, and where a person, a building or a ship may stand. Call it to look at a place before writing near it, to see why a node is refused, or to get the lay of a region; take the nodes you write from find_spots or from this tool's output.",
  `Arguments: scope, and exactly one of at ("hx,hy"), box ({"from": "hx,hy", "to": "hx,hy"}) or around ({"near": "hx,hy" | a place id | {"seat": n}, "distance": hexes up to ${MAX_AROUND}}; a seat stands for its headquarters, else its first unit); grid (true adds a character map, with box or around).`,
  "at answers: the node's row and its six neighbours, ground (land, water or void), material, height, continent (the ids get_map_overview prints), road, the landscape object anchored there, the units, building walls or door on it, whether a person, a building's walls, a cart and a ship may stand there (with why not: water, too steep, blocked), and the places covering it.",
  'box and around answer: node count, shares of ground a person may stand on, blocked, too steep and water, height range, continents with their node counts, landscape objects by kind, units by seat and kind, buildings and places with ids.',
  `grid: up to ${GRID_COLUMNS} x ${GRID_ROWS} characters, one per node or one per square block of nodes on a larger area, with hy labels on each row, hx labels every ${GRID_LABEL_EVERY} columns, a legend, and keys for the places (letters) and buildings it shows.`,
  'Example: {"around": {"near": {"seat": 0}, "distance": 12}, "grid": true}',
].join('\n');

const WHERE = 'pass exactly one of at, box or around.';

/** `read_terrain`: one node in full, or an area's counts and, on request, its character map. */
export async function readTerrain(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  const parsed = parseArgs(ReadTerrainArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const { scope, at, box, around, grid } = parsed.args;
  const opened = openCall(ports, session, scope);
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const refuse = (rows: string) => answered(call, `Nothing was read.\n${rows}`, true);
  const wheres = [at, box, around].filter((where) => where !== undefined).length;
  if (wheres !== 1) return refuse(`badArgument  ${WHERE}`);
  if (at !== undefined && grid === true)
    return refuse('badArgument  grid draws an area: pass box or around with it, or leave grid out.');
  const viewed = await terrainView(call);
  if (!viewed.ok) return refuse(viewed.refusal);
  const { view } = viewed;
  const { lattice } = view;
  if (at !== undefined) {
    const node = nodeOf(at);
    if (!lattice.onMap(node.hx, node.hy))
      return refuse(
        `offMap  at: node ${nodeText(node)} is off the map; nodes run hx 0-${lattice.nodeWidth - 1}, hy 0-${lattice.nodeHeight - 1}.`,
      );
    return answered(call, pointText(view, node));
  }
  let region: Region | null = null;
  if (box !== undefined) {
    const from = nodeOf(box.from);
    const to = nodeOf(box.to);
    const cut = onMapBox(view, {
      minHx: Math.min(from.hx, to.hx),
      maxHx: Math.max(from.hx, to.hx),
      minHy: Math.min(from.hy, to.hy),
      maxHy: Math.max(from.hy, to.hy),
    });
    region = cut === null ? null : boxRegion(cut);
  } else if (around !== undefined) {
    const anchor = resolveAnchor(view, around.near, 'around.near');
    if (!anchor.ok) return refuse(anchor.refusal);
    region = aroundRegion(view, anchor.anchor.node, around.distance, anchor.anchor.text);
  }
  if (region === null)
    return refuse(
      `offMap  the area lies off the map; nodes run hx 0-${lattice.nodeWidth - 1}, hy 0-${lattice.nodeHeight - 1}.`,
    );
  const parts = [areaText(view, region)];
  if (grid === true) parts.push(gridText(view, region));
  return answered(call, parts.join('\n'));
}

/** `read_terrain` as a server lists it. */
export const READ_TERRAIN: AgentTool = {
  name: READ_TERRAIN_NAME,
  description: READ_TERRAIN_DESCRIPTION,
  inputSchema: z.toJSONSchema(ReadTerrainArgs, { io: 'input' }),
  handle: readTerrain,
};
