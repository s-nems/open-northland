import { HALF_CELLS_PER_CELL, type SubMapId } from '@open-northland/data';
import { buildProblemReport, countProblems } from '@open-northland/editor/check';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { headquartersOf, planOf, shownControl, unitsStart } from '@open-northland/editor/players';
import {
  continentLabels,
  groundLatticeOf,
  MIN_CONTINENT_NODES,
  NO_CONTINENT,
  type Rule,
} from '@open-northland/map-format';
import { z } from 'zod';
import { type Call, openCall, refusedOnMap, type ToolReply } from '../call/index.js';
import { controlsText, PLAN_NEEDS_CONTROL, roomSeatsText, seatTitle, stancesText } from '../players/index.js';
import type { AgentPorts } from '../ports/index.js';
import { type AgentSession, MAIN_SCOPE, qualifiedId } from '../session/index.js';
import { mapLanguages, readText } from '../words/index.js';
import { parseArgs } from './args.js';
import { type Continent, continentsOf } from './continents.js';
import { answered } from './reply.js';

export const OverviewArgs = z.strictObject({
  scope: z.string().optional(),
});

/** How many continents of each kind and folders the overview names; the rest are counted. Agent
 *  design values. */
export const MAX_LISTED_CONTINENTS = 12;
export const MAX_LISTED_FOLDERS = 30;
/** How many smaller continents of each kind the overview names by id and node count alone. */
const MAX_NAMED_SMALL = 30;
/** How many rules entering or leaving one sub-map the overview names. An agent design value. */
export const MAX_TRAVEL_RULES = 5;

/** The six rules every answer of this layer assumes, as the server's instructions state them. */
export const WORKING_RULES: readonly string[] = [
  'Call get_map_overview first, and again after an answer says map_changed.',
  'Never invent ids or coordinates: take ids from the read tools and every node from find_spots, read_terrain or another answer, never from memory or arithmetic.',
  'One batch per intent: put everything one request needs into one apply_edits call; each call is one undo step for the player.',
  'Read refusals fully: each row names the path, a code, what was sent and what would work.',
  "Write each text in the map's main language always, and in every other language get_map_overview lists unless the player asks otherwise; the apply_edits answer lists the languages a text still misses.",
  'You cannot save: the player saves the map.',
];

const nodeText = (node: { readonly hx: number; readonly hy: number }): string => `${node.hx},${node.hy}`;

interface Lattice {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly labels: Uint32Array;
  readonly continents: readonly Continent[];
}

/** The continents of `scope`'s terrain, read anew each call: a stroke edits the lanes in place. */
function latticeOf(ports: AgentPorts, { terrain }: MapScopeModel): Lattice {
  const { width, height, names, lanes } = terrain;
  const ground = { names: names.patterns, a: lanes.groundA, b: lanes.groundB };
  const { kinds } = groundLatticeOf(width, height, ground, ports.content.ground);
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  const labels = continentLabels(kinds, nodeWidth, nodeHeight);
  return { nodeWidth, nodeHeight, labels, continents: continentsOf(kinds, labels, nodeWidth, nodeHeight) };
}

interface SeatStart {
  readonly node: { readonly hx: number; readonly hy: number };
  readonly by: 'headquarters' | 'first unit';
}

function seatLines(
  call: Call,
  scope: MapScopeModel,
  lattice: Lattice,
): {
  readonly lines: readonly string[];
  readonly onContinent: ReadonlyMap<number, readonly number[]>;
} {
  const { model } = call.map;
  const { script } = scope;
  const onContinent = new Map<number, number[]>();
  const lines = script.seats.map((entry) => {
    const own = script.units.filter((unit) => unit.seat === entry.seat);
    const headquarters = headquartersOf(own, entry.seat, call.ports.content.checks.isHeadquarters);
    const first = unitsStart(own);
    const start: SeatStart | null =
      headquarters !== undefined
        ? { node: headquarters, by: 'headquarters' }
        : first !== undefined
          ? { node: first, by: 'first unit' }
          : null;
    let where = 'no start (owns no unit)';
    if (start !== null) {
      const { hx, hy } = start.node;
      const label = lattice.labels[hy * lattice.nodeWidth + hx] ?? NO_CONTINENT;
      const continent = label === NO_CONTINENT ? '' : ` on ${qualifiedId(model, call.scope, `c${label}`)}`;
      where = `start ${nodeText(start.node)} (${start.by})${continent}`;
      if (label !== NO_CONTINENT) onContinent.set(label, [...(onContinent.get(label) ?? []), entry.seat]);
    }
    const control = shownControl(script, model.editor.kind, entry);
    const plan = planOf(script, entry.seat) === undefined ? 'no plan' : 'has plan';
    return `${seatTitle(model, entry.seat)}: ${control}, ${entry.tribe}, ${entry.color}, ${where}, ${plan}`;
  });
  return { lines, onContinent };
}

function stanceLines({ script }: MapScopeModel): string {
  return `Teams: the format has none; each ordered seat pair has a stance, neutral unless written. Stances: ${stancesText(script)}. read_players prints the stances, the ending, modules, start settings and each seat's plan.`;
}

function continentLines(call: Call, lattice: Lattice, onContinent: ReadonlyMap<number, readonly number[]>) {
  const lines: string[] = [];
  for (const kind of ['land', 'water'] as const) {
    const all = lattice.continents.filter((continent) => continent.kind === kind);
    const title = kind === 'land' ? 'Continents' : 'Water bodies';
    if (all.length === 0) {
      lines.push(`${title}: none of ${MIN_CONTINENT_NODES} nodes or more.`);
      continue;
    }
    lines.push(`${title} (${all.length}, at least ${MIN_CONTINENT_NODES} nodes each):`);
    for (const continent of all.slice(0, MAX_LISTED_CONTINENTS)) {
      const { box } = continent;
      const seats = onContinent.get(continent.label);
      const id = qualifiedId(call.map.model, call.scope, `c${continent.label}`);
      const starting =
        seats === undefined
          ? ''
          : `; ${seats.length === 1 ? 'seat' : 'seats'} ${seats.join(', ')} ${seats.length === 1 ? 'starts' : 'start'} on it`;
      lines.push(
        `${id}: ${continent.nodes} nodes, box ${box.minHx},${box.minHy} to ${box.maxHx},${box.maxHy}, centre ${nodeText(continent.centre)}, in the ${continent.compass}${starting}`,
      );
    }
    const rest = all.slice(MAX_LISTED_CONTINENTS);
    if (rest.length > 0) {
      const named = rest
        .slice(0, MAX_NAMED_SMALL)
        .map((each) => `${qualifiedId(call.map.model, call.scope, `c${each.label}`)} ${each.nodes}`);
      const unnamed = rest.length - named.length;
      lines.push(
        `and ${rest.length} smaller (${rest.reduce((sum, each) => sum + each.nodes, 0)} nodes in all): ${named.join(', ')}${unnamed > 0 ? ` and ${unnamed} more` : ''}; read_terrain around {"near": id} shows one.`,
      );
    }
  }
  return lines;
}

/** `1 signal`, `2 signals`. */
const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** `(point 249, area 248)`: rows by their kind, in first-seen order. */
function byKind<Row extends { readonly kind: string }>(rows: readonly Row[]): string {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
  return counts.size === 0 ? '' : ` (${[...counts].map(([kind, count]) => `${kind} ${count}`).join(', ')})`;
}

function thingsLine({ script, texts, briefing }: MapScopeModel): string {
  const parts = [
    `${counted(script.places.length, 'place')}${byKind(script.places)}`,
    `${counted(script.groups.length, 'group')}${byKind(script.groups)}`,
    `${counted(script.units.length, 'unit')}${byKind(script.units)}`,
    counted(script.signals.length, 'signal'),
    counted(script.tributes.length, 'tribute'),
    counted(Object.keys(texts.texts).length, 'text'),
    counted(briefing.pages.length, 'page'),
  ];
  return `Things: ${parts.join(', ')}. find_things lists them.`;
}

function folderLines(call: Call, { script }: MapScopeModel): readonly string[] {
  const rules = script.folders.reduce((sum, folder) => sum + folder.rules.length, 0);
  const lines = [
    `Folders (${script.folders.length}, ${counted(rules, 'rule')} in all; read_script reads them):`,
  ];
  for (const folder of script.folders.slice(0, MAX_LISTED_FOLDERS)) {
    const label = folder.label === undefined ? '' : ` ${JSON.stringify(folder.label)}`;
    lines.push(
      `${qualifiedId(call.map.model, call.scope, folder.id)}${label}: ${counted(folder.rules.length, 'rule')}`,
    );
  }
  const rest = script.folders.slice(MAX_LISTED_FOLDERS);
  if (rest.length > 0) lines.push(`and ${rest.length} more folders`);
  return lines;
}

/** Every rule of every scope with its scope, main first. */
function everyRule(model: MapModel): readonly { readonly scope: SubMapId | null; readonly rule: Rule }[] {
  const scopes: (SubMapId | null)[] = [null, ...model.meta.subMaps.map(({ id }) => id)];
  return scopes.flatMap((scope) =>
    scopeOf(model, scope).script.folders.flatMap((folder) => folder.rules.map((rule) => ({ scope, rule }))),
  );
}

/** `main:r12 "Enter the cave", s2:r4 and 1 more`, or `no rule`. */
function travelRules(
  model: MapModel,
  rules: readonly { readonly scope: SubMapId | null; readonly rule: Rule }[],
) {
  if (rules.length === 0) return 'no rule';
  const named = rules.slice(0, MAX_TRAVEL_RULES).map(({ scope, rule }) => {
    const label = rule.label === undefined ? '' : ` ${JSON.stringify(rule.label)}`;
    return `${qualifiedId(model, scope, rule.id)}${label}`;
  });
  const rest = rules.length - named.length;
  return `${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}

/** Each sub-map with the rules that travel to it (travelToMap), its own rules on from its start,
 *  where a rule of the main map that must act inside it hooks, and its rules that return
 *  (returnToMainMap). */
function subMapLines(model: MapModel, scope: SubMapId | null): readonly string[] {
  const { meta } = model;
  if (meta.subMaps.length === 0) return ['Sub-maps: none. Ids print bare.'];
  const rules = everyRule(model);
  const doing = (kind: string) => rules.filter(({ rule }) => rule.actions.some((line) => line.kind === kind));
  const travels = doing('travelToMap');
  const returns = doing('returnToMainMap');
  const lines = [`Sub-maps (${meta.subMaps.length}):`];
  for (const { id, title } of meta.subMaps) {
    const entering = travels.filter(({ rule }) =>
      rule.actions.some((line) => line.kind === 'travelToMap' && line.map === id),
    );
    const leaving = returns.filter((entry) => entry.scope === id);
    const starting = rules.filter((entry) => entry.scope === id && entry.rule.active === true);
    const name = JSON.stringify(readText(title, meta.language)?.words ?? '');
    lines.push(
      `${id} ${name}: entered by ${travelRules(model, entering)}; on entry runs ${travelRules(model, starting)}; returns by ${travelRules(model, leaving)}.`,
    );
  }
  const here = scope ?? MAIN_SCOPE;
  lines.push(
    `This answer is about scope ${here}; pass scope to read another. A rule names ids of its own scope only, so it cannot switch on a rule of another: the rules a sub-map runs on entry are where its work starts.`,
  );
  return lines;
}

function viewLine(call: Call): string {
  const view = call.ports.host.view();
  if (view === null) return 'Player: no map view is shown.';
  const { visible } = view;
  const selected =
    view.selected.length === 0
      ? 'nothing selected'
      : `selected ${view.selected.map((id) => qualifiedId(call.map.model, view.scope, id)).join(', ')}`;
  return `Player: looking at scope ${view.scope ?? MAIN_SCOPE}, nodes ${visible.minHx},${visible.minHy} to ${visible.maxHx},${visible.maxHy}; ${selected}.`;
}

/** `get_map_overview`: what the map is and holds, what the player looks at, and the working rules. */
export async function getMapOverview(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  const parsed = parseArgs(OverviewArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const opened = openCall(ports, session, parsed.args.scope, 'read');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const scope = scopeOf(model, call.scope);
  const lattice = latticeOf(ports, scope);
  const rows = buildProblemReport(await call.map.problems(), model.editor.intended);
  const problems = countProblems(rows);
  const seats = seatLines(call, scope, lattice);
  const room = roomSeatsText(scope.script, model.editor.kind);
  const { width, height } = scope.terrain;
  const lines = [
    `Map kind: ${model.editor.kind}. Main language: ${model.meta.language}. Languages: ${mapLanguages(model).join(', ')}.`,
    `Size: ${width} x ${height} cells, ${lattice.nodeWidth} x ${lattice.nodeHeight} nodes (hx 0-${lattice.nodeWidth - 1}, hy 0-${lattice.nodeHeight - 1}). Positions are nodes "hx,hy", hy growing southward; distances are hexes.`,
    ...subMapLines(model, call.scope),
    '"player N" in sentences and "seat": N in JSON are the same number.',
    `Seats (${scope.script.seats.length}; ${PLAN_NEEDS_CONTROL}). Controls here: ${controlsText(scope.script, model.editor.kind)}.`,
    ...seats.lines,
    ...(room === null ? [] : [room]),
    stanceLines(scope),
    ...continentLines(call, lattice, seats.onContinent),
    ...folderLines(call, scope),
    thingsLine(scope),
    `Problems on the whole map: ${problems.blocks} block play, ${problems.warnings} warnings, ${problems.todo} to do. get_problems lists them.`,
    viewLine(call),
    'Working rules:',
    ...WORKING_RULES.map((rule, at) => `${at + 1}. ${rule}`),
  ];
  return answered(call, lines.join('\n'));
}
