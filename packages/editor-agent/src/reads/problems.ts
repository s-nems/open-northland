import { HALF_CELLS_PER_CELL, type SubMapId } from '@open-northland/data';
import {
  buildProblemReport,
  countProblems,
  type Finding,
  type FixPlace,
  type ProblemRow,
  type ProblemSection,
  type ProblemSubject,
  subjectKey,
} from '@open-northland/editor/check';
import { type CatalogueText, type MapModel, scopeOf } from '@open-northland/editor/model';
import { isMissing, type MapTexts, mapTexts, type TextPlace } from '@open-northland/editor/texts';
import { z } from 'zod';
import { cursorKey, type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { agentLineIndex } from '../script/index.js';
import { type AgentSession, MAIN_SCOPE, qualifiedId } from '../session/index.js';
import { parseArgs } from './args.js';
import { answered, listRoom } from './reply.js';

export const GetProblemsArgs = z.strictObject({
  scope: z.string().optional(),
  cursor: z.string().optional(),
});

/** How many findings of one row are listed; the rest are counted. An agent design value. */
export const MAX_FINDINGS_PER_ROW = 10;
/** How many texts a missing-translation fix names; the rest are counted. An agent design value. */
export const MAX_NAMED_TEXTS = 10;
const NARROW = 'narrow with scope';
const INDEX_NOTE = 'Indexes count from 0, as in the JSON you write.';

const SECTION_WORDS: Readonly<Record<ProblemSection, string>> = {
  blocks: 'blocks play',
  warning: 'warning',
  todo: 'to do',
  intended: 'intended (the author marked it so)',
};

const nodeText = (node: { readonly hx: number; readonly hy: number }): string => `${node.hx},${node.hy}`;

/** The node of cell `cell` of a `width`-cell row: cell (c, r) is node (2c + (r & 1), 2r). */
function cellNode(cell: number, width: number): { readonly hx: number; readonly hy: number } {
  const column = cell % width;
  const row = (cell - column) / width;
  return { hx: HALF_CELLS_PER_CELL * column + (row & 1), hy: HALF_CELLS_PER_CELL * row };
}

function subjectText(model: MapModel, { subMap, thing }: ProblemSubject): string {
  const where = model.subMaps.size === 0 ? '' : ` in ${subMap ?? MAIN_SCOPE}`;
  switch (thing.kind) {
    case 'map':
      return `the map${where}`;
    case 'seat':
      return `seat ${thing.seat}${where}`;
    case 'cell': {
      const terrain = scopeOf(model, subMap).terrain;
      return `cell at node ${nodeText(cellNode(thing.cell, terrain.width))}${where}`;
    }
    case 'id':
      return qualifiedId(model, subMap, thing.id);
    case 'asset':
      return `file ${thing.asset}`;
  }
}

function placeText(model: MapModel, place: TextPlace): string {
  switch (place.kind) {
    case 'record':
      return qualifiedId(model, place.subMap, place.text);
    case 'subMapTitle':
    case 'subMapDescription':
      return `${place.kind} of ${place.subMap}`;
    case 'title':
    case 'description':
    case 'modeTitle':
    case 'modeDescription':
      return `the map's ${place.kind}`;
  }
}

/** The texts a player of `language` reads in the main language instead, the first few named. */
function missingText(model: MapModel, texts: MapTexts, language: FixLanguage): string {
  const required = model.meta.language;
  const missing = texts.entries().filter((entry) => isMissing(entry, language, required));
  const named = missing.slice(0, MAX_NAMED_TEXTS).map((entry) => placeText(model, entry.place));
  const rest = missing.length - named.length;
  return `write ${language} for ${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''} (only texts the player sees count: search_catalogue concept texts)`;
}

/** A path into a seat's plan as JSON reads it: `tasks[8].soldiers.max`. */
const pathText = (path: readonly (string | number)[]): string =>
  path.map((step, at) => (typeof step === 'number' ? `[${step}]` : at === 0 ? step : `.${step}`)).join('');

type FixLine = NonNullable<Extract<FixPlace, { readonly kind: 'rule' }>['line']>;

/** `conditions[1]`: a line of rule `rule` by its index in the JSON read_script prints, or `repeat` for
 *  the time condition folded into it. */
function lineText(model: MapModel, subMap: SubMapId | null, rule: string, line: FixLine): string {
  const held = scopeOf(model, subMap)
    .script.folders.flatMap((folder) => folder.rules)
    .find((each) => each.id === rule);
  const index = held === undefined ? line.index : agentLineIndex(held, line.list, line.index);
  return index === null ? 'repeat' : `${line.list}[${index}]`;
}

type FixLanguage = Extract<FixPlace, { readonly kind: 'missingTexts' }>['language'];

function fixText(model: MapModel, texts: () => MapTexts, subMap: SubMapId | null, to: FixPlace): string {
  const id = (value: string) => qualifiedId(model, subMap, value);
  switch (to.kind) {
    case 'rule':
      return `rule ${id(to.rule)}${to.line === undefined ? '' : ` ${lineText(model, subMap, to.rule, to.line)}`}`;
    case 'ending':
      return 'the ending';
    case 'addon':
      return `module ${to.addon}`;
    case 'group':
      return `group ${id(to.group)}`;
    case 'place':
      return `place ${id(to.place)}`;
    case 'seat':
      return `seat ${to.seat}`;
    case 'plan':
      return `seat ${to.seat} plan at ${pathText(to.path)}`;
    case 'players':
      return 'the seats';
    case 'unit':
      return `unit ${id(to.unit)}`;
    case 'text':
      return `text ${qualifiedId(model, to.subMap, to.text)}`;
    case 'page':
      return `page ${qualifiedId(model, to.subMap, to.page)}`;
    case 'missingTexts':
      return missingText(model, texts(), to.language);
    case 'description':
      return 'the map description';
    case 'mode':
      return 'module mode';
    case 'file':
      return `file ${to.asset}`;
    case 'map':
      return `the map's ${to.stage}`;
  }
}

function findingText(model: MapModel, texts: () => MapTexts, finding: Finding): string {
  const at = finding.node === undefined ? '' : ` at ${nodeText(finding.node)}`;
  const fix =
    finding.fix === null ? '' : `; fix: ${fixText(model, texts, finding.subject.subMap, finding.fix.to)}`;
  return `  - ${subjectText(model, finding.subject)}${at}${fix}`;
}

/** The parameters of a check's message that number a row of a list from one, by the list's JSON name:
 *  the agent reads `tasks[8]` for the editor's „task 9”, as read_players and the JSON count. */
const NUMBERED_PARAMS: Readonly<Record<string, string>> = { task: 'tasks' };
/** Stands in a numbered parameter's place while the catalogue writes the sentence; no catalogue text
 *  holds it. */
const MARK = '§';

/** A check's message in the words port's English, with `extra` parameters; a row of a list it
 *  numbers is named by its index from 0. */
export function checkText(
  ports: Pick<AgentPorts, 'words'>,
  message: CatalogueText,
  extra: Readonly<Record<string, string | number>> = {},
): string {
  const params: Record<string, string | number> = { ...message.params, ...extra };
  const indexes: { readonly param: string; readonly mark: string; readonly index: string }[] = [];
  for (const [param, list] of Object.entries(NUMBERED_PARAMS)) {
    const number = message.params[param];
    if (typeof number !== 'number') continue;
    const mark = `${MARK}${param}${MARK}`;
    params[param] = mark;
    indexes.push({ param, mark, index: `${list}[${number - 1}]` });
  }
  let text = ports.words.text({ key: message.key, params });
  for (const { param, mark, index } of indexes)
    text = text.replaceAll(`${param} ${mark}`, index).replaceAll(mark, index);
  return text;
}

/** A row's sentence counts its findings and the things they are about, as the editor's list reads it. */
function rowSentence(ports: AgentPorts, { message, findings }: ProblemRow): string {
  const subjects = new Set(findings.map((finding) => subjectKey(finding.subject))).size;
  return checkText(ports, message, { count: message.params.count ?? findings.length, subjects });
}

function rowText(ports: AgentPorts, model: MapModel, texts: () => MapTexts, row: ProblemRow): string {
  const lines = [`[${SECTION_WORDS[row.section]}] ${row.check}: ${rowSentence(ports, row)}`];
  for (const finding of row.findings.slice(0, MAX_FINDINGS_PER_ROW))
    lines.push(findingText(model, texts, finding));
  const rest = row.findings.length - MAX_FINDINGS_PER_ROW;
  if (rest > 0) lines.push(`  - and ${rest} more`);
  return lines.join('\n');
}

/** `get_problems`: the map's check rows, as the editor's check list shows them, paged. */
export async function getProblems(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  const parsed = parseArgs(GetProblemsArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const { scope, cursor } = parsed.args;
  const opened = openCall(ports, session, scope ?? MAIN_SCOPE, 'read');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const key = cursorKey('get_problems', parsed.args);
  const page = readCursor(cursor, call.start.rev, key);
  if (!page.ok) return answered(call, ['Nothing was read.', page.refusal].join('\n'), true);
  const findings = (await call.map.problems()).filter(
    (finding) => scope === undefined || finding.subject.subMap === call.scope,
  );
  const rows = buildProblemReport(findings, model.editor.intended);
  const counts = countProblems(rows);
  const intended = rows.length - counts.blocks - counts.warnings - counts.todo;
  const about = scope === undefined ? 'the whole map' : `scope ${scope}`;
  const before = [
    `Problems of ${about}: ${counts.blocks} block play, ${counts.warnings} warnings, ${counts.todo} to do, ${intended} intended.`,
  ];
  if (rows.length === 0) return answered(call, before.join('\n'));
  const indexed = findings.some(
    ({ fix }) => fix?.to.kind === 'plan' || (fix?.to.kind === 'rule' && fix.to.line !== undefined),
  );
  if (indexed) before.push(INDEX_NOTE);
  let texts: MapTexts | undefined;
  const textsOnce = (): MapTexts => {
    texts ??= mapTexts(model);
    return texts;
  };
  const listed = rows.map(
    (row): ListRow => ({
      get text() {
        return rowText(ports, model, textsOnce, row);
      },
    }),
  );
  const list = listPage(rowsOf(listed), {
    offset: page.offset,
    rev: call.start.rev,
    key,
    changedSince: page.changedSince,
    room: listRoom(call, before),
    narrow: NARROW,
  });
  return answered(call, [...before, list.text].join('\n'));
}
