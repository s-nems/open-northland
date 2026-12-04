import { SEAT_MAX, type Seat } from '@open-northland/data';
import { type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import {
  bannedName,
  bansOf,
  papersOf,
  planOf,
  type SeatControl,
  shownControl,
} from '@open-northland/editor/players';
import type { ScriptDocument } from '@open-northland/map-format';
import { z } from 'zod';
import { type Call, openCall, refusalLine, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { listedSchema, parseArgs } from '../reads/args.js';
import { answered } from '../reads/reply.js';
import { ruleReading } from '../script/index.js';
import { type AgentSession, MAIN_SCOPE } from '../session/index.js';
import { seatStart } from '../terrain/index.js';
import type { AgentTool } from '../tools/index.js';
import { counted, endingLine } from './ending.js';
import { planLines } from './plan.js';
import { roomSeatsText, seatTitle } from './seats.js';
import { moduleLines, startLines } from './settings.js';
import { flagsText, pairText, stancesText } from './stances.js';

export const READ_PLAYERS_NAME = 'read_players';

export const ReadPlayersArgs = z.strictObject({
  scope: z.string().optional(),
  seat: z.number().int().min(0).max(SEAT_MAX).optional(),
  detail: z.enum(['summary', 'full']).optional(),
});

type SeatEntry = ScriptDocument['seats'][number];

/** The controls whose seat the computer runs, the only ones the editor offers a plan for. */
const PLANNED_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);

/** What each control means when the match starts; search_catalogue concept seats tells the rest. */
export const CONTROL_MEANINGS: Readonly<Record<SeatControl, string>> = {
  human: 'a person plays it, and left untaken it stands idle',
  room: 'the lobby decides: a person, the computer (its default in single player), or nobody (out of the match)',
  computer: "the game's computer player plays it",
  mapAi: "the computer plays it with the map's plan, and a lobby peace does not hold it back",
  closed: 'out of the match: none of its units are placed',
  idle: 'nobody plays it, not even the computer, and its units stand',
};

/** `room: the lobby decides ...; mapAi: ...`: the meaning of each control the seats hold. */
export function controlsText(script: ScriptDocument, kind: Parameters<typeof shownControl>[1]): string {
  const held = new Set(script.seats.map((entry) => shownControl(script, kind, entry)));
  return [...held].map((control) => `${control}: ${CONTROL_MEANINGS[control]}`).join('; ');
}

/** What the player changes so the agent may write a seat's plan. */
export const PLAN_NEEDS_CONTROL =
  "a plan runs only on a computer or mapAi seat; for any other seat the player first sets its control to Computer or Map AI in the editor's Players stage";

function startText(call: Call, script: ScriptDocument, seat: Seat): string {
  const start = seatStart(script.units, seat, call.ports.content.checks.isHeadquarters);
  return start === null
    ? 'no start (owns no unit)'
    : `start ${start.unit.hx},${start.unit.hy} (${start.by} ${start.unit.id})`;
}

/** `seat 1: mapAi, viking, red, start 4,4 (headquarters u2), plan (1 condition, 2 tasks)`. */
function seatLine(call: Call, script: ScriptDocument, entry: SeatEntry): string {
  const control = shownControl(script, call.map.model.editor.kind, entry);
  const plan = planOf(script, entry.seat);
  const planned =
    plan === undefined
      ? 'no plan'
      : `plan (${counted(plan.conditions.length, 'condition')}, ${counted(plan.tasks.length, 'task')})${PLANNED_CONTROLS.has(control) ? '' : ', kept but not run'}`;
  const flags = entry.neverDies === true ? ', never dies' : '';
  return `${seatTitle(call.map.model, entry.seat)}: ${control}, ${entry.tribe}, ${entry.color}, ${startText(call, script, entry.seat)}, ${planned}${flags}`;
}

/** The map-wide part of the answer: seats, stances, the ending, modules and the start's lists. */
function overviewLines(call: Call, scope: MapScopeModel): string[] {
  const { script } = scope;
  const { model } = call.map;
  const main = call.scope === null;
  const flags = flagsText(script);
  const room = roomSeatsText(script, model.editor.kind);
  return [
    `Seats (${script.seats.length}; ${PLAN_NEEDS_CONTROL}). Controls here: ${controlsText(script, model.editor.kind)}.`,
    ...script.seats.map((entry) => seatLine(call, script, entry)),
    ...(room === null ? [] : [room]),
    `Stances (from->to, neutral unless written; the format has no teams; write with type "stance", id "from->to"): ${stancesText(script)}.`,
    ...(flags === null ? [] : [`Relation flags (read only): ${flags}.`]),
    main
      ? endingLine({ editor: model.editor, script })
      : `Ending: the main map's; read_players with scope "${MAIN_SCOPE}" prints it.`,
    'Modules (type "module", id its name):',
    ...moduleLines({ script, meta: model.meta }, main).map((line) => `  ${line}`),
    'Start (type "start", id the list):',
    ...startLines(script).map((line) => `  ${line}`),
    'read_players with seat prints that seat in full with its plan.',
  ];
}

/** Why `entry`'s plan is not the agent's to write, and what the player does instead. */
function notPlannedText(control: string, seat: Seat, held: boolean): string {
  const kept = held ? ' The plan it keeps does not run.' : '';
  return `The computer does not run seat ${seat} (${control}), so the editor offers it no plan and apply_edits refuses one.${kept} To give it a plan, the player sets its control to Computer or Map AI in the editor's Players stage.`;
}

/** One seat in full: its line, its stance toward each other seat, its papers and bans, its plan. */
function seatLines(call: Call, scope: MapScopeModel, entry: SeatEntry, json: boolean): string[] {
  const { script } = scope;
  const { seat } = entry;
  const control = shownControl(script, call.map.model.editor.kind, entry);
  const pairs = script.seats
    .filter((other) => other.seat !== seat)
    .map((other) => pairText(script, seat, other.seat));
  const papers = papersOf(script, seat).map(({ row, index }) => `[${index}] ${JSON.stringify(row)}`);
  const bans = bansOf(script, seat).map(
    ({ row, index }) => `[${index}] ${row.kind} ${bannedName(row)} (${row.tribe})`,
  );
  const lines = [
    seatLine(call, script, entry),
    `control ${control}: ${CONTROL_MEANINGS[control]}.`,
    `stances: ${pairs.length === 0 ? 'no other seat' : pairs.join('; ')}`,
    `papers (index in start papers): ${papers.length === 0 ? 'none' : papers.join(', ')}`,
    `bans (index in start bans): ${bans.length === 0 ? 'none' : bans.join(', ')}`,
  ];
  const plan = planOf(script, seat);
  const planned = PLANNED_CONTROLS.has(control);
  if (!planned) lines.push(notPlannedText(control, seat, plan !== undefined));
  else if (plan === undefined)
    lines.push(
      `no plan: the computer plays seat ${seat} alone. A plan op writes one, and the seat reads as mapAi from then on.`,
    );
  if (plan !== undefined)
    lines.push(
      ...planLines(
        plan,
        script,
        ruleReading(call.ports, call.map.model, call.scope),
        json,
        call.ports.content.checks.isHeadquarters,
      ),
    );
  return lines;
}

/** `read_players`: the scope's seats, stances, ending, modules and start lists; with `seat`, that seat
 *  in full with its plan. */
export async function readPlayers(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  const parsed = parseArgs(ReadPlayersArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const opened = openCall(ports, session, parsed.args.scope, 'read');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const scope = scopeOf(call.map.model, call.scope);
  const { seat, detail = 'summary' } = parsed.args;
  if (seat === undefined) return answered(call, overviewLines(call, scope).join('\n'));
  const entry = scope.script.seats.find((each) => each.seat === seat);
  if (entry === undefined) {
    const listed = scope.script.seats.map((each) => each.seat).join(', ');
    return answered(
      call,
      refusalLine('unknownSeat', `got ${seat}. This scope has the seats ${listed}.`),
      true,
    );
  }
  return answered(call, seatLines(call, scope, entry, detail === 'full').join('\n'));
}

export const READ_PLAYERS_DESCRIPTION = [
  "Reads one scope's players: each seat (control, tribe, colour, start, plan), the stances between seats, the ending as the editor chooses it (sentence, etag, value), the modules and the start's papers, bans and weather with their etags.",
  'seat: that seat in full: its stance toward every other seat, its papers and bans, and its plan with its etag, each condition with its index and slot and each task with its index, as sentences with ids. detail "full" adds the plan\'s JSON as a replace writes it.',
  'Write what it prints with apply_edits: types stance, ending, module, start and plan; search_catalogue in "entities" gives each value, in "plan" each row kind.',
].join('\n');

export const READ_PLAYERS: AgentTool = {
  name: READ_PLAYERS_NAME,
  description: READ_PLAYERS_DESCRIPTION,
  inputSchema: listedSchema(ReadPlayersArgs),
  readOnly: true,
  handle: readPlayers,
};
