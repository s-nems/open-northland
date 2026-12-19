import { createProblemChecker, type Finding, mapChecks } from '@open-northland/editor/check';
import { commitDocumentEdit } from '@open-northland/editor/history';
import { type MapContent, type MapModel, scopeOf } from '@open-northland/editor/model';
import { ruleStep } from '@open-northland/editor/rules';
import { recordsSwap } from '@open-northland/editor/texts';
import { z } from 'zod';
import { cappedReply } from '../budget/index.js';
import { type Call, openCall, refusedOnMap, replied, type ToolReply } from '../call/index.js';
import type { AgentPorts, HostBusy } from '../ports/index.js';
import { ruleReading } from '../script/index.js';
import type { AgentSession, MapMemory, SeenDocuments } from '../session/index.js';
import { type PlaceCheck, placeCheck } from '../spots/index.js';
import { type ScopeLattice, scopeLattice } from '../terrain/index.js';
import type { AgentTool } from '../tools/index.js';
import type { BatchInput, PageChecker } from './batch.js';
import type { EditCode } from './codes.js';
import { APPLY_EDITS_DESCRIPTION } from './description.js';
import { type Plan, planBatch } from './engine.js';
import { isRecord, isRowOp, parseCall, unknownKeys } from './envelope.js';
import { type Draft, draftContent } from './handler.js';
import { type JsonPath, type Problem, problem, refusalText, sent } from './problems.js';
import { isRecipeOp, plainOps } from './recipes/expand.js';
import { newRefusals } from './references.js';
import {
  appliedCall,
  checkedBatch,
  followsDryRun,
  MAX_CHECKED_BATCHES,
  payloadOf,
  type Recall,
  recall,
  remember,
  rememberChecked,
  rememberDryRun,
  type SpentCheck,
  spendChecked,
  withoutDryRun,
} from './requests.js';
import { type Outcome, resultText } from './result.js';
import { jsonSchemaOf, OpSchema } from './schema.js';
import { recordChanges } from './texts.js';
import { type UnitPlacing, unitPlacing } from './units/ground.js';
import { UNIT_TYPE } from './units/value.js';

export const APPLY_EDITS_NAME = 'apply_edits';

/** The op types whose writes earn a note on the ground under them. */
const PLACE_TYPES: ReadonlySet<unknown> = new Set(['point', 'area', 'square', 'route']);
/** The op type whose writes earn a note on the continents its places lie on. */
const PLAN_TYPE = 'plan';

/** The arguments as a client lists them; the handler checks each op whole. */
const InputSchema = z.strictObject({
  ops: z.array(OpSchema).min(1).optional(),
  note: z.string().optional(),
  scope: z.string().optional(),
  request_id: z.string().optional(),
  dry_run: z.boolean().optional().describe('check, apply nothing'),
  apply: z.string().optional(),
});

/** The checks whose intended mark an answer of the session spelled out. */
const MARK_HINTS: MapMemory<Set<string>> = { make: () => new Set() };

const isRowOpWord = (op: unknown): boolean => typeof op === 'string' && isRowOp(op);

/** A cut answer keeps its header line and its last line, which says whether the batch was applied. */
const KEPT_WHOLE = { head: 1, tail: 1 } as const;

const answer = (call: Call, body: string, isError = false): ToolReply =>
  cappedReply(replied(call, body, isError), KEPT_WHOLE);

function busyProblem(busy: HostBusy): Problem {
  const message =
    busy.kind === 'loading'
      ? 'The map view is loading; it ends by itself. Call again in a moment.'
      : `The player has ${busy.what} open; an edit now would join it. Do not poll: ask the player to finish it, then call again.`;
  return problem(null, 'busy', message);
}

const MAP_CHANGED =
  'Another map was opened while the call ran. Call get_map_overview, then send the batch again if it still applies.';
const CHANGED_DURING_CALL =
  'The map changed while the call ran (an edit, an undo, a redo or a terrain stroke). Send the batch again; read what changed first if the batch writes there.';

/** The scope's documents as they stand now, which a batch is validated against and made from; the
 *  model's scope object is live, so its documents are taken out of it. */
function inputOf(
  ports: AgentPorts,
  model: MapModel,
  call: Call,
  placing: PlaceCheck | null,
  units: UnitPlacing | undefined,
  marks: { readonly findings: readonly Finding[]; readonly checker: PageChecker } | undefined,
  lattice: ScopeLattice | undefined,
): BatchInput {
  const { script, texts, briefing } = scopeOf(model, call.scope);
  return {
    map: model,
    scope: call.scope,
    documents: { script, texts, briefing },
    editor: model.editor,
    meta: model.meta,
    ports,
    placing,
    ...(units === undefined ? {} : { units }),
    ...(marks === undefined ? {} : marks),
    ...(lattice === undefined ? {} : { lattice }),
  };
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The documents `plan` makes of `input`; an editor function that fails throws. */
function draftOf(plan: Plan, input: BatchInput): Draft {
  const base = input.documents;
  const draft: Draft = {
    script: base.script,
    texts: base.texts,
    briefing: base.briefing,
    editor: input.editor,
    meta: input.meta,
    main: input.scope === null,
    parts: new Set(),
    touched: [],
    notes: [],
  };
  for (const edit of plan.edits) edit(draft);
  return draft;
}

const changes = (input: BatchInput, draft: Draft): boolean =>
  draft.script !== input.documents.script ||
  draft.briefing !== input.documents.briefing ||
  draft.editor !== input.editor ||
  draft.meta !== input.meta ||
  recordChanges(input.documents.texts, draft.texts).size > 0;

/** The editor's own checks of `model`'s map, run on a map as a batch leaves it. */
function pageChecker(ports: AgentPorts, model: MapModel): PageChecker {
  const { checks } = ports.content;
  return {
    ids: new Set(mapChecks(model, checks).flatMap((check) => check.ids)),
    run(map: MapContent) {
      // The checks read the map's documents only; the rest of the model stays the open one's.
      const view: MapModel = { ...model, ...map };
      return createProblemChecker(mapChecks(view, checks)).refresh(view);
    },
  };
}

/** `apply_edits`: validates a batch whole, then applies it as one undo step or refuses every problem;
 *  a dry run answers what it would write and a token that applies it as checked, committing nothing. */
export async function applyEdits(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  if (isRecord(args) && args.apply !== undefined) return applyChecked(ports, session, args);
  const scope = isRecord(args) && typeof args.scope === 'string' ? args.scope : undefined;
  const opened = openCall(ports, session, scope, 'write');
  if (!opened.ok) return opened.reply;
  return runBatch(opened.call, args, null);
}

/** The keys a call that applies a checked batch takes. */
const APPLY_KEYS = ['apply', 'note', 'request_id'] as const;

const spentText = (token: string, spent: SpentCheck | 'unknown'): string => {
  if (spent === 'applied')
    return `got "${token}", which applied its batch already; a token applies once, so nothing was applied now. Read what it wrote with read_script or find_things; sending the batch again would write it twice. An apply sent with a request_id answers a retry under that request_id with its answer.`;
  const why =
    spent === 'stale'
      ? 'the map changed after its check'
      : `this session holds no batch under it: it was never given, or is forgotten, as a session keeps the ${MAX_CHECKED_BATCHES} newest checked batches of the open map`;
  return `got "${token}", which applies nothing: ${why}. Send the batch again, with dry_run to check it first.`;
};

/** The answer to a call under `requestId` that `recalled` says was applied before; null for a new one. */
function recalledReply(call: Call, requestId: string, recalled: Recall, ops: number): ToolReply | null {
  const refuse = (problems: readonly Problem[]) => answer(call, refusalText(problems, ops), true);
  switch (recalled.kind) {
    case 'new':
      return null;
    case 'replay':
      return answer(
        call,
        `replay: request_id "${requestId}" was applied before; nothing was applied now. Its answer was:\n${recalled.body}`,
      );
    case 'untold':
      return answer(
        call,
        `replay: request_id "${requestId}" was applied before; nothing was applied now. The undo history no longer tells whether the player undid it: read what it wrote before sending it again with a new request_id. Its answer was:\n${recalled.body}`,
      );
    case 'undone': {
      const message = `"${requestId}" was applied, then the player undid it; nothing of it is applied now. Ask the player whether it should apply again; to apply it, send the batch with a new request_id.`;
      return refuse([problem(['request_id'], 'requestUndone', message)]);
    }
    case 'reused': {
      const message = `got "${requestId}", which an applied call with other arguments used. Use a new request_id for a new batch.`;
      return refuse([problem(['request_id'], 'requestIdReused', message)]);
    }
  }
}

/** The answer to a retry of an apply whose token applied already, under the request id it applied
 *  with: its replay. Null where the token did not apply or the request id names another call. */
function appliedReplay(ports: AgentPorts, session: AgentSession, token: string, requestId: unknown) {
  const applied = appliedCall(session, token);
  const map = ports.map();
  if (typeof requestId !== 'string' || applied === undefined || map === null) return null;
  const recalled = recall(session, map.history, requestId, applied.payload);
  if (recalled.kind === 'new' || recalled.kind === 'reused') return null;
  const opened = openCall(ports, session, applied.scope, 'write');
  return opened.ok ? recalledReply(opened.call, requestId, recalled, 0) : opened.reply;
}

/** Which part of `before`, the documents a batch was checked on, `now` no longer holds. */
function changedSince(before: SeenDocuments, now: SeenDocuments): string | null {
  const parts = (['script', 'texts', 'briefing', 'editor', 'meta'] as const).filter(
    (part) => before[part] !== now[part],
  );
  return parts.length === 0 ? null : parts.join(', ');
}

/** `{"apply": token}`: commits the batch a dry run checked, while the map stands as it did then. */
async function applyChecked(
  ports: AgentPorts,
  session: AgentSession,
  args: Readonly<Record<string, unknown>>,
): Promise<ToolReply> {
  const { apply: token } = args;
  const problems = unknownKeys(args, APPLY_KEYS, [], () => 'The token applies the checked batch as it was. ');
  if (typeof token !== 'string') {
    const message = `got ${sent(token)}. apply takes the token a dry run answered.`;
    problems.unshift(problem(['apply'], 'invalidValue', message));
  }
  if (typeof token !== 'string' || problems.length > 0)
    return refusedOnMap(ports, session, refusalText(problems, 0));
  const first = checkedBatch(session, token);
  if (typeof first === 'string') {
    const replay = first === 'applied' ? appliedReplay(ports, session, token, args.request_id) : null;
    if (replay !== null) return replay;
    const unknown = problem(['apply'], 'unknownToken', spentText(token, first));
    return refusedOnMap(ports, session, refusalText([unknown], 0));
  }
  const scope = typeof first.args.scope === 'string' ? first.args.scope : undefined;
  const opened = openCall(ports, session, scope, 'write');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  // Opening the call forgets the tokens of a map opened since.
  const checked = checkedBatch(session, token);
  const count = Array.isArray(first.args.ops) ? first.args.ops.length : 0;
  const refuse = (path: JsonPath, code: EditCode, message: string) =>
    answer(call, refusalText([problem(path, code, message)], count), true);
  if (typeof checked === 'string') return refuse(['apply'], 'unknownToken', spentText(token, checked));
  const batch = {
    ...checked.args,
    ...(args.note === undefined ? {} : { note: args.note }),
    ...(args.request_id === undefined ? {} : { request_id: args.request_id }),
  };
  const parsed = parseCall(batch);
  if (!parsed.ok) return answer(call, refusalText(parsed.problems, count), true);
  const { model } = call.map;
  const changed = changedSince(checked.documents, {
    ...scopeOf(model, call.scope),
    editor: model.editor,
    meta: model.meta,
  });
  if (changed !== null || checked.rev !== call.start.rev) spendChecked(session, token, 'stale');
  if (changed !== null) {
    const message = `the scope's ${changed} changed since the check at rev ${checked.rev}. Read what changed, then send the batch again, with dry_run to check it first.`;
    return refuse(['apply'], 'scopeChangedSinceCheck', message);
  }
  if (checked.rev !== call.start.rev) {
    const message = `the map moved from rev ${checked.rev} to rev ${call.start.rev} since the check (another scope, the terrain, an undo or a redo), though this scope's documents stand. Send the batch again, with dry_run to check it first.`;
    return refuse(['apply'], 'mapChangedSinceCheck', message);
  }
  const busy = ports.host.busy();
  if (busy !== null) return answer(call, refusalText([busyProblem(busy)], count), true);
  return runBatch(call, batch, token);
}

/** The host's findings of the open map, or null where it could not read them. */
async function findingsOf(call: Call): Promise<readonly Finding[] | null> {
  try {
    return await call.map.problems();
  } catch {
    return null;
  }
}

/**
 * Runs the batch `args` names on `call`'s scope: a dry run, or a write, answered in short where it
 * follows a dry run of the same batch or applies a checked one, whose `token` it spends once the batch
 * is committed. What the call reads before its awaits stands only while the map stays as it was.
 */
async function runBatch(call: Call, args: unknown, token: string | null): Promise<ToolReply> {
  const { ports, session } = call;
  const scope = isRecord(args) && typeof args.scope === 'string' ? args.scope : undefined;
  const { model, history } = call.map;
  const opened = { generation: model.generation, state: history.state };
  const refuse = (problems: readonly Problem[], ops: number) =>
    answer(call, refusalText(problems, ops), true);
  const moved = (): Problem | null =>
    ports.map() !== call.map
      ? problem(null, 'mapChanged', MAP_CHANGED)
      : model.generation !== opened.generation || history.state !== opened.state
        ? problem(null, 'changedDuringCall', CHANGED_DURING_CALL)
        : null;
  const opCount = isRecord(args) && Array.isArray(args.ops) ? args.ops.length : 0;
  const parsed = parseCall(args);
  if (!parsed.ok) return refuse(parsed.problems, parsed.ops);
  const { ops, note, requestId, dryRun } = parsed.args;
  const busy = dryRun ? null : ports.host.busy();
  if (busy !== null) return refuse([busyProblem(busy)], opCount);
  const writesPlaces = ops.some((op) => isRecipeOp(op) || (isRecord(op) && PLACE_TYPES.has(op.type)));
  const placing = writesPlaces ? await placeCheck(ports, model, call.scope) : null;
  const writesUnits = ops.some((op) => isRecord(op) && op.type === UNIT_TYPE);
  const units = writesUnits ? await unitPlacing(call) : undefined;
  const marksChecks = ops.some((op) => isRecord(op) && op.type === 'check');
  const marks = marksChecks
    ? { findings: await call.map.problems(), checker: pageChecker(ports, model) }
    : undefined;
  const writesPlans = ops.some((op) => isRecord(op) && (op.type === PLAN_TYPE || isRowOpWord(op.op)));
  const lattice = writesPlans ? scopeLattice(call, scopeOf(model, call.scope).terrain) : undefined;

  const outcome = (
    input: BatchInput,
    plan: Plan,
    draft: Draft,
    checks: Outcome['checks'],
    compact = false,
  ): string => {
    const map = checks === null ? draftContent(model, call.scope, draft) : model;
    return resultText({
      ports,
      reading: ruleReading(ports, map, call.scope),
      map,
      scope: call.scope,
      opCount: ops.length,
      note,
      names: plan.names,
      base: input.documents,
      draft,
      changed: changes(input, draft),
      checks,
      compact,
      hinted: session.kept(MARK_HINTS),
    });
  };

  const expandOnly = ops.some((op) => isRecipeOp(op) && op.expand === true);
  const movedBefore = moved();
  if (movedBefore !== null) return refuse([movedBefore], opCount);
  if (dryRun || expandOnly) {
    const input = inputOf(ports, model, call, placing, units, marks, lattice);
    const planned = planBatch(input, ops);
    if (!planned.ok) return refuse(planned.problems, ops.length);
    try {
      const draft = draftOf(planned.plan, input);
      const broken = newRefusals(ports, model, call.scope, draft);
      if (broken.length > 0) return refuse(broken, ops.length);
      const { expansions } = planned.plan;
      const plain =
        expansions.length === 0
          ? ''
          : `${expandOnly ? '' : '\n'}The same batch in plain ops, which apply as the recipe ops do:\n${JSON.stringify(
              {
                ...(scope === undefined ? {} : { scope }),
                note,
                ops: plainOps(ops, expansions),
              },
            )}`;
      if (expandOnly) return answer(call, `Expanded: nothing was applied. ${plain}`);
      rememberDryRun(session, payloadOf(args), call.start.rev);
      const documents = { ...input.documents, editor: input.editor, meta: input.meta };
      const checkedArgs = withoutDryRun(isRecord(args) ? args : {});
      const token = rememberChecked(session, { args: checkedArgs, rev: call.start.rev, documents });
      const applyLine = `\napply it as checked: {"apply": "${token}"}`;
      return answer(call, `${outcome(input, planned.plan, draft, null)}${plain}${applyLine}`);
    } catch (error) {
      return refuse([problem(null, 'internal', `${errorText(error)}.`)], ops.length);
    }
  }

  const short = followsDryRun(session, payloadOf(args), call.start.rev) || token !== null;
  const payload = requestId === undefined ? null : payloadOf(args);
  if (requestId !== undefined && payload !== null) {
    const recalled = recalledReply(call, requestId, recall(session, history, requestId, payload), ops.length);
    if (recalled !== null) return recalled;
  }

  const input = inputOf(ports, model, call, placing, units, marks, lattice);
  const planned = planBatch(input, ops);
  if (!planned.ok) return refuse(planned.problems, ops.length);
  const before = await findingsOf(call);
  const movedAfter = moved();
  if (movedAfter !== null) return refuse([movedAfter], ops.length);
  const busyNow = ports.host.busy();
  if (busyNow !== null) return refuse([busyProblem(busyNow)], ops.length);

  const { plan } = planned;
  const base = input.documents;
  const stateBefore = history.state;
  let draft: Draft;
  try {
    draft = draftOf(plan, input);
    const broken = newRefusals(ports, model, call.scope, draft);
    if (broken.length > 0) return refuse(broken, ops.length);
    const parts = [...draft.parts];
    commitDocumentEdit(model, history, {
      stage: 'rules',
      subMap: call.scope,
      step: ruleStep('agent', { note }),
      swaps: [
        { document: 'script', subMap: call.scope, base: base.script, next: draft.script, parts },
        { document: 'editor', base: input.editor, next: draft.editor, parts },
        { document: 'meta', base: input.meta, next: draft.meta, parts },
        recordsSwap(call.scope, base.texts, recordChanges(base.texts, draft.texts)),
        {
          document: 'briefing',
          subMap: call.scope,
          base: base.briefing,
          next: draft.briefing,
          parts,
        },
      ],
    });
  } catch (error) {
    return refuse([problem(null, 'internal', `${errorText(error)}.`)], ops.length);
  }
  const step = changes(input, draft) ? { before: stateBefore, after: history.state } : null;
  const seen = { ...base, editor: input.editor, meta: input.meta };
  session.wrote(call.map, call.scope, seen, step === null ? null : { states: step, note });
  if (token !== null)
    spendChecked(session, token, 'applied', {
      payload: payloadOf(args),
      ...(scope === undefined ? {} : { scope }),
    });
  // The applied batch is remembered before the findings are read, so a retry never applies it twice.
  if (requestId !== undefined && payload !== null)
    remember(session, requestId, payload, outcome(input, plan, draft, { before, after: null }, short), step);
  const body = outcome(input, plan, draft, { before, after: await findingsOf(call) }, short);
  if (requestId !== undefined && payload !== null) remember(session, requestId, payload, body, step);
  return answer(call, body);
}

/** `apply_edits` as a server lists it. */
export const APPLY_EDITS: AgentTool = {
  name: APPLY_EDITS_NAME,
  description: APPLY_EDITS_DESCRIPTION,
  inputSchema: jsonSchemaOf(InputSchema),
  readOnly: false,
  handle: applyEdits,
};
