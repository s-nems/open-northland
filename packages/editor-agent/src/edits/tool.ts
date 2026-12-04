import { createProblemChecker, type Finding, mapChecks } from '@open-northland/editor/check';
import { commitDocumentEdit } from '@open-northland/editor/history';
import { type MapContent, type MapModel, scopeOf } from '@open-northland/editor/model';
import { ruleStep } from '@open-northland/editor/rules';
import { recordsSwap } from '@open-northland/editor/texts';
import { z } from 'zod';
import { cappedReply } from '../budget/index.js';
import { type Call, openCall, replied, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { ruleReading } from '../script/index.js';
import type { AgentSession, MapMemory } from '../session/index.js';
import { type PlaceCheck, placeCheck } from '../spots/index.js';
import { type ScopeLattice, scopeLattice } from '../terrain/index.js';
import type { AgentTool } from '../tools/index.js';
import type { BatchInput, PageChecker } from './batch.js';
import { APPLY_EDITS_DESCRIPTION } from './description.js';
import { type Plan, planBatch } from './engine.js';
import { isRecord, isRowOp, parseCall } from './envelope.js';
import { type Draft, draftContent } from './handler.js';
import { type Problem, problem, refusalText } from './problems.js';
import { isRecipeOp, plainOps } from './recipes/expand.js';
import { brokenReferences } from './references.js';
import { followsDryRun, payloadOf, recall, remember, rememberDryRun } from './requests.js';
import { type Outcome, resultText } from './result.js';
import { recordChanges } from './texts.js';
import { type UnitPlacing, unitPlacing } from './units/ground.js';
import { UNIT_TYPE } from './units/value.js';

export const APPLY_EDITS_NAME = 'apply_edits';

/** The op types whose writes earn a note on the ground under them. */
const PLACE_TYPES: ReadonlySet<unknown> = new Set(['point', 'area', 'square']);
/** The op type whose writes earn a note on the continents its places lie on. */
const PLAN_TYPE = 'plan';

/** The arguments as a client lists them: loose about ops, which the handler checks one by one. */
const InputSchema = z.strictObject({
  ops: z
    .array(
      z.looseObject({
        op: z
          .string()
          .describe(
            'create, replace, patch, delete, move, add_lines, set_fields, remove_line, recipe, add_condition, add_task, set_condition, set_task, remove_condition, remove_task',
          ),
        type: z
          .string()
          .optional()
          .describe(
            'rule, folder, point, area, square, group, unit, signal, tribute, text, page, check, stance, ending, module, start, plan',
          ),
      }),
    )
    .min(1),
  note: z.string(),
  scope: z.string().optional().describe('required with sub-maps'),
  request_id: z.string().optional(),
  dry_run: z.boolean().optional().describe('check, apply nothing'),
});

/** The checks whose intended mark an answer of the session spelled out. */
const MARK_HINTS: MapMemory<Set<string>> = { make: () => new Set() };

const isRowOpWord = (op: unknown): boolean => typeof op === 'string' && isRowOp(op);

/** A cut answer keeps its header line and its last line, which says whether the batch was applied. */
const KEPT_WHOLE = { head: 1, tail: 1 } as const;

const answer = (call: Call, body: string, isError = false): ToolReply =>
  cappedReply(replied(call, body, isError), KEPT_WHOLE);

function busyProblem(what: string): Problem {
  const message = `The player has ${what} open; an edit now would join it. Do not poll: ask the player to finish it, then call again.`;
  return problem(null, 'busy', message);
}

const MAP_CHANGED =
  'Another map was opened while the call ran. Call get_map_overview, then send the batch again if it still applies.';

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

const sameInput = (a: BatchInput, b: BatchInput): boolean =>
  a.editor === b.editor &&
  a.meta === b.meta &&
  a.documents.script === b.documents.script &&
  a.documents.texts === b.documents.texts &&
  a.documents.briefing === b.documents.briefing;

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
 *  a dry run answers what it would write and commits nothing. */
export async function applyEdits(
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
): Promise<ToolReply> {
  const scope = isRecord(args) && typeof args.scope === 'string' ? args.scope : undefined;
  const opened = openCall(ports, session, scope, 'write');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model, history } = call.map;
  const refuse = (problems: readonly Problem[], ops: number) =>
    answer(call, refusalText(problems, ops), true);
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
  if (dryRun || expandOnly) {
    const input = inputOf(ports, model, call, placing, units, marks, lattice);
    const planned = planBatch(input, ops);
    if (!planned.ok) return refuse(planned.problems, ops.length);
    try {
      const draft = draftOf(planned.plan, input);
      const broken = brokenReferences(model, call.scope, draft);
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
      return answer(call, `${outcome(input, planned.plan, draft, null)}${plain}`);
    } catch (error) {
      return refuse([problem(null, 'internal', `${errorText(error)}.`)], ops.length);
    }
  }

  const short = followsDryRun(session, payloadOf(args), call.start.rev);
  const payload = requestId === undefined ? null : payloadOf(args);
  if (requestId !== undefined && payload !== null) {
    const recalled = recall(session, history, requestId, payload);
    switch (recalled.kind) {
      case 'new':
        break;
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
        return refuse([problem(['request_id'], 'requestUndone', message)], ops.length);
      }
      case 'reused': {
        const message = `got "${requestId}", which an applied call with other arguments used. Use a new request_id for a new batch.`;
        return refuse([problem(['request_id'], 'requestIdReused', message)], ops.length);
      }
    }
  }

  let input = inputOf(ports, model, call, placing, units, marks, lattice);
  let planned = planBatch(input, ops);
  if (!planned.ok) return refuse(planned.problems, ops.length);
  const before = await call.map.problems();
  if (ports.map() !== call.map) return refuse([problem(null, 'mapChanged', MAP_CHANGED)], ops.length);
  const busyNow = ports.host.busy();
  if (busyNow !== null) return refuse([busyProblem(busyNow)], ops.length);
  const now = inputOf(ports, model, call, placing, units, marks, lattice);
  if (!sameInput(input, now)) {
    input = now;
    planned = planBatch(input, ops);
    if (!planned.ok) return refuse(planned.problems, ops.length);
  }

  const { plan } = planned;
  const base = input.documents;
  const stateBefore = history.state;
  let draft: Draft;
  try {
    draft = draftOf(plan, input);
    const broken = brokenReferences(model, call.scope, draft);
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
  const after = await call.map.problems();
  const body = outcome(input, plan, draft, { before, after }, short);
  if (requestId !== undefined && payload !== null) remember(session, requestId, payload, body, step);
  return answer(call, body);
}

/** `apply_edits` as a server lists it. */
export const APPLY_EDITS: AgentTool = {
  name: APPLY_EDITS_NAME,
  description: APPLY_EDITS_DESCRIPTION,
  inputSchema: z.toJSONSchema(InputSchema, { io: 'input' }),
  readOnly: false,
  handle: applyEdits,
};
