import { commitDocumentEdit } from '@open-northland/editor/history';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import { ruleStep } from '@open-northland/editor/rules';
import { z } from 'zod';
import { cappedReply } from '../budget/index.js';
import { type Call, openCall, replied, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { ruleReading } from '../script/index.js';
import type { AgentSession } from '../session/index.js';
import type { AgentTool } from '../tools/index.js';
import type { BatchInput } from './batch.js';
import { planBatch } from './engine.js';
import { isRecord, MAX_NOTE_CHARS, parseCall } from './envelope.js';
import type { Draft } from './handler.js';
import { type Problem, problem, refusalText } from './problems.js';
import { payloadOf, recall, remember } from './requests.js';
import { resultText } from './result.js';

export const APPLY_EDITS_NAME = 'apply_edits';

const EXAMPLE = {
  note: 'Add the beach quest',
  ops: [
    { op: 'create', type: 'folder', as: '$quest', value: { label: 'Beach quest' } },
    {
      op: 'create',
      type: 'rule',
      as: '$arrive',
      value: {
        folder: '$quest',
        label: 'Bjarni reaches the village',
        conditions: [{ kind: 'peopleInArea', people: 'g1', area: 'a1' }],
        actions: [{ kind: 'switchOnRule', rule: '$reward' }],
      },
    },
    {
      op: 'create',
      type: 'rule',
      as: '$reward',
      value: {
        folder: '$quest',
        label: 'Reward',
        active: false,
        conditions: [{ kind: 'ruleLastHeld', rule: '$arrive' }],
        actions: [{ kind: 'winMatch', seat: 0 }],
      },
    },
  ],
};

/** The example batch the description shows, which applies to a map holding group g1 and place a1. */
export const EXAMPLE_BATCH: unknown = EXAMPLE;

export const APPLY_EDITS_DESCRIPTION = [
  'Writes rules and folders of one scope as one undo step: every op is checked first, then all apply or none does. One call is one intent the player could undo as a whole (add a quest, fix a rule, tidy a folder); send unrelated changes as separate calls.',
  `Arguments: ops (a list), note (one line of 1..${MAX_NOTE_CHARS} characters naming the change; the undo step is named after it), scope ("main" or a sub-map id; required on a map with sub-maps), request_id (optional; a retry with the same id and arguments returns the first answer instead of applying twice).`,
  'An op is {"op", "type", "id" | "as", "if_match"?, "value"?}; type is "rule" or "folder".',
  '- create: {"op": "create", "type": "rule", "as": "$name", "value": {...}}. The server assigns the id. "$name" stands for it in every other op and field of the call, before or after its create, and the answer maps each $name to its id. A rule value takes label, folder (default: the last folder), active (true), visible (false), objective (a text id), skip (false), require ("all"), repeat (false), conditions ([]) and actions ([]). A folder value takes label.',
  '- replace: the whole rule as read_script detail "full" prints its JSON, with "if_match": its etag. A field left null where the stored line has it null may stay null.',
  '- patch: header fields of a rule (label, active, visible, objective, skip, require, repeat; null clears label or objective) or the label of a folder.',
  '- delete: a rule, or a folder whose rules join the folder before it. A rule that other rules name is refused unless the op says "uses": "remove_lines", which deletes those lines with it.',
  '- move: a rule to "folder" (at its end), "before" a rule, or both; its id may be a $name.',
  'Ids are accepted bare or qualified by the scope (r12, main:r12). A line is {"kind": ..., fields}; search_catalogue gives each kind\'s fields, and an optional field left out takes the neutral value its signature shows. repeat is false, true, {"every": s} or {"pause": s}.',
  'if_match is the etag a read or an answer printed; replace needs it, patch, delete and move check it when given. A mismatch is refused as stale with the entity as it stands now: build on that, never on an older read.',
  'A refusal starts "Nothing was applied." and lists every problem: where in your arguments (ops[2].value.actions[0].job), a code, what you sent and what would work. Fix them all and send the whole call again. "busy" means the player is in the middle of an edit: do not poll, ask the player to finish it.',
  "The answer gives each written rule's sentence, new etag and change, notes on how a value reads back, and the check problems the batch added or removed.",
  `Example, a folder and two rules naming each other: ${JSON.stringify(EXAMPLE)}`,
].join('\n');

/** The arguments as a client lists them: loose about ops, which the handler checks one by one. */
const InputSchema = z.strictObject({
  ops: z
    .array(
      z.looseObject({
        op: z.string().describe('create, replace, patch, delete or move'),
        type: z.string().describe('rule or folder'),
      }),
    )
    .min(1),
  note: z.string().describe('One line naming the change; the undo step takes it.'),
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  request_id: z.string().optional().describe('An id a retry repeats to get the first answer back.'),
});

const answer = (call: Call, body: string, isError = false): ToolReply =>
  cappedReply(replied(call, body, isError));

function busyProblem(what: string): Problem {
  const message = `The player has ${what} open; an edit now would join it. Do not poll: ask the player to finish it, then call again.`;
  return problem(null, 'busy', message);
}

const MAP_CHANGED =
  'Another map was opened while the call ran. Call get_map_overview, then send the batch again if it still applies.';

/** The scope's documents as they stand now, which a batch is validated against and made from; the
 *  model's scope object is live, so its documents are taken out of it. */
function inputOf(ports: AgentPorts, model: MapModel, call: Call): BatchInput {
  const { script, texts, briefing } = scopeOf(model, call.scope);
  return {
    map: model,
    scope: call.scope,
    documents: { script, texts, briefing },
    editor: model.editor,
    ports,
  };
}

const sameInput = (a: BatchInput, b: BatchInput): boolean =>
  a.editor === b.editor &&
  a.documents.script === b.documents.script &&
  a.documents.texts === b.documents.texts &&
  a.documents.briefing === b.documents.briefing;

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** `apply_edits`: validates a batch whole, then applies it as one undo step or refuses every problem. */
export async function applyEdits(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  const scope = isRecord(args) && typeof args.scope === 'string' ? args.scope : undefined;
  const opened = openCall(ports, session, scope);
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model, history } = call.map;
  const refuse = (problems: readonly Problem[], ops: number) =>
    answer(call, refusalText(problems, ops), true);
  const opCount = isRecord(args) && Array.isArray(args.ops) ? args.ops.length : 0;
  const busy = ports.host.busy();
  if (busy !== null) return refuse([busyProblem(busy)], opCount);
  const parsed = parseCall(args);
  if (!parsed.ok) return refuse(parsed.problems, parsed.ops);
  const { ops, note, requestId } = parsed.args;

  const payload = requestId === undefined ? null : payloadOf(args);
  if (requestId !== undefined && payload !== null) {
    const recalled = recall(session, model, requestId, payload);
    if (recalled.kind === 'replay') {
      return answer(
        call,
        `replay: request_id "${requestId}" was applied before; nothing was applied now. Its answer was:\n${recalled.body}`,
      );
    }
    if (recalled.kind === 'reused') {
      const message = `got "${requestId}", which an applied call with other arguments used. Use a new request_id for a new batch.`;
      return refuse([problem(['request_id'], 'requestIdReused', message)], ops.length);
    }
  }

  let input = inputOf(ports, model, call);
  let planned = planBatch(input, ops);
  if (!planned.ok) return refuse(planned.problems, ops.length);
  const before = await call.map.problems();
  if (ports.map() !== call.map) return refuse([problem(null, 'mapChanged', MAP_CHANGED)], ops.length);
  const busyNow = ports.host.busy();
  if (busyNow !== null) return refuse([busyProblem(busyNow)], ops.length);
  const now = inputOf(ports, model, call);
  if (!sameInput(input, now)) {
    input = now;
    planned = planBatch(input, ops);
    if (!planned.ok) return refuse(planned.problems, ops.length);
  }

  const { plan } = planned;
  const base = input.documents;
  const draft: Draft = {
    script: base.script,
    editor: input.editor,
    parts: new Set(),
    touched: [],
    notes: [],
  };
  try {
    for (const edit of plan.edits) edit(draft);
    const parts = [...draft.parts];
    commitDocumentEdit(model, history, {
      stage: 'rules',
      subMap: call.scope,
      step: ruleStep('agent', { note }),
      swaps: [
        { document: 'script', subMap: call.scope, base: base.script, next: draft.script, parts },
        { document: 'editor', base: input.editor, next: draft.editor, parts },
      ],
    });
  } catch (error) {
    return refuse([problem(null, 'internal', `${errorText(error)}.`)], ops.length);
  }
  const recorded = draft.script !== base.script || draft.editor !== input.editor;
  session.wrote(model, call.scope, base);
  const after = await call.map.problems();
  const body = resultText({
    ports,
    reading: ruleReading(ports, model, call.scope),
    scope: call.scope,
    opCount: ops.length,
    note,
    names: plan.names,
    draft,
    recorded,
    before,
    after,
  });
  if (requestId !== undefined && payload !== null) remember(session, model, requestId, payload, body);
  return answer(call, body);
}

/** `apply_edits` as a server lists it. */
export const APPLY_EDITS: AgentTool = {
  name: APPLY_EDITS_NAME,
  description: APPLY_EDITS_DESCRIPTION,
  inputSchema: z.toJSONSchema(InputSchema, { io: 'input' }),
  handle: applyEdits,
};
