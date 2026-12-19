import { freeIds } from '@open-northland/editor/model';
import { idNumber } from '@open-northland/map-format';
import { bareId } from '../session/index.js';
import { nearestThings, nearestWords } from '../words/index.js';
import { type Batch, type BatchInput, type BatchName, createBatch, scopeProblem } from './batch.js';
import { BUTTON_HANDLER } from './buttons.js';
import { CHECK_HANDLER } from './checks.js';
import { COUNTER_HANDLER } from './counters.js';
import {
  BATCH_NAME,
  type DELETE_USES,
  isLineOp,
  isRowOp,
  MAX_BATCH_OPS,
  MAX_RECIPE_OPS,
  type OpName,
  type ParsedOp,
  parseOp,
  tooManyOps,
  tooManyRecipes,
} from './envelope.js';
import { FOLDER_HANDLER } from './folders.js';
import { GROUP_HANDLER } from './groups.js';
import type { Draft, EntityHandler, EntityType, HandlerDocuments, NewIds, Validation } from './handler.js';
import { missionNotes } from './mission-notes.js';
import { PAGE_HANDLER } from './pages/pages.js';
import { AREA_HANDLER, POINT_HANDLER, ROUTE_HANDLER, SQUARE_HANDLER } from './places.js';
import { ENDING_HANDLER } from './players/ending.js';
import { MODE_HANDLER } from './players/mode.js';
import { PLAN_HANDLER } from './players/plan/plan.js';
import { STANCE_HANDLER } from './players/stance.js';
import { START_HANDLER } from './players/start.js';
import { type JsonPath, type Problem, problem } from './problems.js';
import { QUESTION_HANDLER } from './questions.js';
import { type Expansion, expandRecipe, isRecipeOp, partsPrefix } from './recipes/expand.js';
import { RULE_HANDLER } from './rules.js';
import { SIGNAL_HANDLER, TRIBUTE_HANDLER } from './slotted.js';
import { TEXT_HANDLER } from './texts.js';
import { labelStep } from './things.js';
import { emptiedGroupNotes } from './units/patch.js';
import { UNIT_HANDLER } from './units/units.js';
import { UNIT_TYPE } from './units/value.js';

/** The entity types `apply_edits` writes, in the order their creates apply: a folder and the things
 *  rules name are in place before a rule goes in. A new type registers here. */
export const HANDLERS: { readonly [Type in EntityType]: EntityHandler } = {
  folder: FOLDER_HANDLER,
  point: POINT_HANDLER,
  area: AREA_HANDLER,
  square: SQUARE_HANDLER,
  route: ROUTE_HANDLER,
  group: GROUP_HANDLER,
  unit: UNIT_HANDLER,
  signal: SIGNAL_HANDLER,
  tribute: TRIBUTE_HANDLER,
  counter: COUNTER_HANDLER,
  button: BUTTON_HANDLER,
  question: QUESTION_HANDLER,
  text: TEXT_HANDLER,
  page: PAGE_HANDLER,
  stance: STANCE_HANDLER,
  ending: ENDING_HANDLER,
  mode: MODE_HANDLER,
  start: START_HANDLER,
  plan: PLAN_HANDLER,
  rule: RULE_HANDLER,
  check: CHECK_HANDLER,
};
export const ENTITY_TYPES = Object.keys(HANDLERS) as EntityType[];

const isEntityType = (type: string): type is EntityType => type in HANDLERS;
type DeleteUses = (typeof DELETE_USES)[number];

/** When each op applies: creates first, so every id the batch allocates comes out as allocated and a
 *  new folder is in place for its rules; line ops after the patch of their rule, which they build on;
 *  deletions after the rules they clear lines from were written; the labels, then the check marks
 *  last ({@link labelStep}). Within a phase ops apply in their order, so line ops of one rule read each
 *  other's work. */
const PHASES: Readonly<Record<OpName, number>> = {
  create: 0,
  replace: 1,
  patch: 1,
  move: 1,
  add_lines: 2,
  set_fields: 2,
  remove_line: 2,
  add_condition: 2,
  add_task: 2,
  set_condition: 2,
  set_task: 2,
  remove_condition: 2,
  remove_task: 2,
  delete: 3,
};

/** A batch every op of which validated: its edits in the order they apply, and its names. */
export interface Plan {
  readonly edits: readonly ((draft: Draft) => void)[];
  /** Each `$name` of the batch with its new id. */
  readonly names: ReadonlyMap<string, string>;
  /** Each create by op index with its new id, named or not. */
  readonly created: ReadonlyMap<number, string>;
  /** The plain ops each recipe op of the call stands for. */
  readonly expansions: readonly Expansion[];
}

export type PlanResult =
  | { readonly ok: true; readonly plan: Plan }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** An op whose type and op word are known, with the entity it writes. */
interface Targeted {
  readonly op: ParsedOp;
  readonly type: EntityType;
  readonly id: string;
}

function validateOp(handler: EntityHandler, op: ParsedOp, id: string, batch: Batch): Validation | undefined {
  switch (op.op) {
    case 'create':
      return handler.ops.create?.validate(op, id, batch);
    case 'replace':
      return handler.ops.replace?.validate(op, id, batch);
    case 'patch':
      return handler.ops.patch?.validate(op, id, batch);
    case 'delete':
      return handler.ops.delete?.validate(op, id, batch);
    case 'move':
      return handler.ops.move?.validate(op, id, batch);
    case 'add_lines':
      return handler.ops.add_lines?.validate(op, id, batch);
    case 'set_fields':
      return handler.ops.set_fields?.validate(op, id, batch);
    case 'remove_line':
      return handler.ops.remove_line?.validate(op, id, batch);
    case 'add_condition':
      return handler.ops.add_condition?.validate(op, id, batch);
    case 'add_task':
      return handler.ops.add_task?.validate(op, id, batch);
    case 'set_condition':
      return handler.ops.set_condition?.validate(op, id, batch);
    case 'set_task':
      return handler.ops.set_task?.validate(op, id, batch);
    case 'remove_condition':
      return handler.ops.remove_condition?.validate(op, id, batch);
    case 'remove_task':
      return handler.ops.remove_task?.validate(op, id, batch);
  }
}

/** What `uses` a delete of each type takes: a unit consents to the losses its deletion leaves, every
 *  other type removes the rule lines naming it. */
const LEAVE_EMPTY: DeleteUses = 'leave_empty';
const usesOf = (type: EntityType): DeleteUses => (type === UNIT_TYPE ? LEAVE_EMPTY : 'remove_lines');

/** The op's type and op word checked against the registry, and a delete's `uses` against its type. */
function typeProblem(op: ParsedOp): Problem | null {
  const at: JsonPath = ['ops', op.index];
  if (!isEntityType(op.type)) {
    const message = `got "${op.type}". apply_edits writes ${ENTITY_TYPES.join(', ')}.`;
    return problem([...at, 'type'], 'unknownType', message);
  }
  const takes = Object.keys(HANDLERS[op.type].ops);
  if (!takes.includes(op.op))
    return problem(
      [...at, 'op'],
      'unsupportedOp',
      `got "${op.op}". A ${op.type} takes the ops ${takes.join(', ')}.`,
    );
  if (op.op === 'patch' && op.uses !== undefined && (op.type !== UNIT_TYPE || op.uses !== LEAVE_EMPTY)) {
    const message = `got "${op.uses}". Only a unit's patch takes "uses": "${LEAVE_EMPTY}", which gives a seat's last headquarters to another seat.`;
    return problem([...at, 'uses'], 'invalidValue', message);
  }
  if (op.op !== 'delete' || op.uses === undefined || op.uses === usesOf(op.type)) return null;
  const message = `got "${op.uses}". A ${op.type}'s delete takes "uses": "${usesOf(op.type)}".`;
  return problem([...at, 'uses'], 'invalidValue', message);
}

/** The numbers one space of ids holds as a batch allocates from it: the stored ones and those given so
 *  far, the largest of them, and the lowest slot that may still be free. */
interface IdSpace {
  readonly numbers: Set<number>;
  largest: number;
  slot: number;
}

function idSpace(taken: Iterable<string>): IdSpace {
  const space: IdSpace = { numbers: new Set(), largest: 0, slot: 0 };
  for (const id of taken) {
    const number = idNumber(id);
    space.numbers.add(number);
    if (number > space.largest) space.largest = number;
  }
  return space;
}

/** `ids.count` new ids as the editor gives them, none of whose numbers `space` holds, which takes
 *  them; null once the ids or slots ran out. */
function newIds(ids: NewIds, space: IdSpace): string[] | null {
  const { prefix, count = 1, slots, skip } = ids;
  let made: string[] | null;
  if (slots !== undefined) {
    const free: string[] = [];
    let slot = space.slot;
    for (; slot < slots && free.length < count; slot += 1)
      if (!space.numbers.has(slot)) free.push(`${prefix}${slot}`);
    if (free.length < count) return null;
    space.slot = slot;
    made = free;
  } else {
    const largest = space.largest === 0 ? [] : [`${prefix}${space.largest}`];
    made = freeIds(prefix, largest, count);
    if (made !== null && skip !== undefined && made.some((id) => idNumber(id) === skip)) {
      const past = freeIds(prefix, made, 1);
      made = past === null ? null : [...made.filter((id) => idNumber(id) !== skip), ...past];
    }
  }
  for (const id of made ?? []) {
    const number = idNumber(id);
    space.numbers.add(number);
    if (number > space.largest) space.largest = number;
  }
  return made;
}

/** Every create's new id, allocated as the editor will give them, and the batch's `$name`s. */
function allocate(
  input: BatchInput,
  creates: readonly ParsedOp[],
): {
  names: Map<string, BatchName>;
  created: Map<number, string>;
  more: Map<number, readonly string[]>;
  problems: Problem[];
} {
  const names = new Map<string, BatchName>();
  const created = new Map<number, string>();
  const more = new Map<number, readonly string[]>();
  const problems: Problem[] = [];
  const spaces = new Map<string, IdSpace>();
  for (const op of creates) {
    if (op.op !== 'create' || !isEntityType(op.type)) continue;
    const handler = HANDLERS[op.type];
    const at: JsonPath = ['ops', op.index, 'as'];
    if (op.as !== undefined && !BATCH_NAME.test(op.as)) {
      const message = `got "${op.as}". A batch name is "$" and a letter, then letters, digits or "_": "$intro".`;
      problems.push(problem(at, 'badName', message));
      continue;
    }
    const earlier = op.as === undefined ? undefined : names.get(op.as);
    if (earlier !== undefined) {
      problems.push(problem(at, 'duplicateName', `got "${op.as}", which ops[${earlier.op}] already gives.`));
      continue;
    }
    const ids = handler.newId(op, input.documents);
    const key = ids.space ?? ids.prefix;
    const space = spaces.get(key) ?? idSpace(ids.taken());
    spaces.set(key, space);
    const [id, ...rest] = newIds(ids, space) ?? [];
    if (id === undefined) {
      problems.push(
        ids.slots === undefined
          ? problem(['ops', op.index], 'noFreeId', `The ${op.type} ids of the scope ran out.`)
          : problem(
              ['ops', op.index],
              'noFreeSlot',
              `No slot is left for a new ${op.type}: the game has ${ids.slots} and the scope's ${op.type}s hold them all. Deletions apply after creates, so a ${op.type} deleted in a call frees its slot for the next call.`,
            ),
      );
      continue;
    }
    created.set(op.index, id);
    if (rest.length > 0) more.set(op.index, rest);
    const named = handler.named?.(op) ?? (handler.target === undefined ? {} : { target: handler.target });
    if (op.as !== undefined) names.set(op.as, { name: op.as, type: op.type, id, op: op.index, ...named });
  }
  return { names, created, more, problems };
}

/** The documents a handler reads its stored entities from, as `input` holds them. */
const handlerDocuments = (input: BatchInput): HandlerDocuments => ({
  ...input.documents,
  editor: input.editor,
  meta: input.meta,
  main: input.scope === null,
});

/** The stored entity a non-create op writes, or why it names none. */
function targetOf(
  op: ParsedOp,
  type: EntityType,
  input: BatchInput,
  names: ReadonlyMap<string, BatchName>,
  stored: ReadonlyMap<string, ReturnType<EntityHandler['stored']>>,
): { readonly id: string; readonly fresh: boolean } | Problem {
  if (op.op === 'create') throw new Error('apply_edits: a create has no target');
  const at: JsonPath = ['ops', op.index, 'id'];
  const handler = HANDLERS[type];
  if (op.id.startsWith('$')) {
    const entry = names.get(op.id);
    if (entry === undefined) {
      const known = [...names.keys()];
      const hint =
        known.length === 0 ? 'The batch names nothing.' : `Names: ${nearestWords(op.id, known).join(', ')}.`;
      return problem(at, 'unknownName', `got "${op.id}". No create of this batch gives it. ${hint}`);
    }
    if (entry.type !== type) {
      return problem(
        at,
        'wrongKind',
        `"${op.id}" names the new ${entry.type} ${entry.id}; this op writes a ${type}.`,
      );
    }
    if (handler.ops[op.op]?.takesNew !== true) {
      const message = `"${op.id}" is the ${type} ops[${entry.op}] creates; write it whole in that create.`;
      return problem(at, 'newInBatch', message);
    }
    return { id: entry.id, fresh: true };
  }
  const bare = bareId(input.scope, op.id);
  if (!bare.ok) return scopeProblem(input, op.id, at, 'target');
  const things = stored.get(type);
  if (things?.has(bare.id) === true) return { id: bare.id, fresh: false };
  const own = handler.missing?.(bare.id, handlerDocuments(input));
  if (own !== undefined) return problem(at, own.code, own.message);
  const nearest = things === undefined ? [] : nearestThings(bare.id, [...things.values()]);
  const hint = nearest.length === 0 ? `The scope has no ${type}.` : `Nearest: ${nearest.join(', ')}.`;
  return problem(at, 'unknownId', `got "${op.id}". ${hint}`);
}

/** `etag 1a2b json {...}`: the stored entity as a refusal prints it to build on. */
function nowText(target: Targeted, input: BatchInput): string {
  const handler = HANDLERS[target.type];
  const documents = handlerDocuments(input);
  return `etag ${handler.etag(documents, target.id)} json ${handler.current(documents, target.id)}`;
}

/** Why `if_match` is not the etag of the stored entity: the entity as it stands now, to retry with. */
function staleProblem(op: ParsedOp, target: Targeted, input: BatchInput): Problem | null {
  if (op.op === 'create' || !('if_match' in op) || op.if_match === undefined) return null;
  if (op.if_match === HANDLERS[target.type].etag(handlerDocuments(input), target.id)) return null;
  const message = `got "${op.if_match}"; ${target.id} changed since it was read. Now: ${nowText(target, input)}`;
  return problem(['ops', op.index, 'if_match'], 'stale', message);
}

/** Why a replace has no `if_match`: it needs the etag the entity was read with, printed with it here. */
function unmatchedProblem(op: ParsedOp, target: Targeted, input: BatchInput): Problem | null {
  if (op.op !== 'replace' || op.if_match !== undefined) return null;
  const message = `a replace needs the etag ${target.id} was read with. Now: ${nowText(target, input)}`;
  return problem(['ops', op.index, 'if_match'], 'missingField', message);
}

const OP_VERBS: Readonly<Record<OpName, string>> = {
  create: 'creates',
  replace: 'replaces',
  patch: 'patches',
  delete: 'deletes',
  move: 'moves',
  add_lines: 'adds lines to',
  set_fields: 'sets fields of',
  remove_line: 'removes a line of',
  add_condition: 'adds a condition to',
  add_task: 'adds a task to',
  set_condition: 'sets a condition of',
  set_task: 'sets a task of',
  remove_condition: 'removes a condition of',
  remove_task: 'removes a task of',
};

/** The ops of one entity so far: the one that writes or deletes it, the one that moves it, and the
 *  first that writes its lines. */
interface Held {
  write?: ParsedOp;
  move?: ParsedOp;
  lines?: ParsedOp;
}

/** Whether `op` edits rows of an entity in place: a rule's lines or a plan's rows. */
const editsRows = (op: ParsedOp): boolean => isLineOp(op.op) || isRowOp(op.op);

/** The earlier op `op` clashes with: one intent is one op per entity, but a move may join a replace,
 *  a patch or line ops, a patch may join line ops, and line or plan row ops may follow each other. */
function clashOf(held: Held, op: ParsedOp): ParsedOp | undefined {
  if (op.op === 'move') return held.move ?? (held.write?.op === 'delete' ? held.write : undefined);
  if (editsRows(op)) return held.write?.op === 'patch' ? undefined : held.write;
  if (op.op === 'patch') return held.write;
  return held.write ?? held.lines ?? (op.op === 'delete' ? held.move : undefined);
}

function sameTargetProblems(targets: readonly Targeted[]): Problem[] {
  const problems: Problem[] = [];
  const seen = new Map<string, Held>();
  for (const { op, type, id } of targets) {
    const key = `${type} ${id}`;
    const held = seen.get(key) ?? {};
    seen.set(key, held);
    const clash = clashOf(held, op);
    if (clash !== undefined) {
      const message = `ops[${clash.index}] already ${OP_VERBS[clash.op]} ${id}; write one op per ${type} (a move may join a replace, patch or line ops; a patch may join line ops; line ops may follow each other, and so may plan row ops).`;
      problems.push(problem(['ops', op.index, 'id'], 'sameTarget', message));
    } else if (op.op === 'move') held.move = op;
    else if (editsRows(op)) held.lines ??= op;
    else held.write = op;
  }
  return problems;
}

/**
 * Validates `rawOps` whole against `input`: every op's envelope, type, target, etag and value, then the
 * checks that read the whole batch. Every problem is collected; a plan only when there is none.
 */
/** The batch of `rawOps` before its ops validate, the recipe ops at `skipped` left out; and what
 *  refused an op's envelope or target. */
function prepare(input: BatchInput, rawOps: readonly unknown[], skipped: ReadonlySet<number>) {
  const problems: Problem[] = [];
  const ops: (ParsedOp | null)[] = rawOps.map((raw, index) => {
    if (skipped.has(index)) return null;
    const parsed = parseOp(raw, index);
    if (!parsed.ok) {
      problems.push(...parsed.problems);
      return null;
    }
    const wrong = typeProblem(parsed.op);
    if (wrong === null) return parsed.op;
    problems.push(wrong);
    return null;
  });
  const valid = ops.filter((op): op is ParsedOp => op !== null);
  const allocated = allocate(
    input,
    valid.filter((op) => op.op === 'create'),
  );
  problems.push(...allocated.problems);

  const findings = input.findings ?? [];
  const documents = handlerDocuments(input);
  const stored = new Map(
    ENTITY_TYPES.map((type) => [type, HANDLERS[type].stored(documents, findings)] as const),
  );
  const targets: Targeted[] = [];
  for (const op of valid) {
    // `typeProblem` let only registered types through.
    const type = op.type as EntityType;
    if (op.op === 'create') {
      const id = allocated.created.get(op.index);
      if (id !== undefined) targets.push({ op, type, id });
      continue;
    }
    const target = targetOf(op, type, input, allocated.names, stored);
    if ('code' in target) {
      problems.push(target);
      continue;
    }
    const targeted = { op, type, id: target.id };
    const stale = target.fresh ? null : staleProblem(op, targeted, input);
    if (stale !== null) problems.push(stale);
    else targets.push(targeted);
    const unmatched = target.fresh ? null : unmatchedProblem(op, targeted, input);
    if (unmatched !== null) problems.push(unmatched);
  }
  const clashes = sameTargetProblems(targets.filter(({ op }) => op.op !== 'create'));
  problems.push(...clashes);

  const deleted = new Set(targets.filter(({ op }) => op.op === 'delete').map(({ id }) => id));
  const moved = new Set(targets.filter(({ op }) => op.op === 'move').map(({ id }) => id));
  const ids = new Map(targets.map(({ op, id }) => [op.index, id]));
  const batch = createBatch(
    input,
    ops,
    allocated.names,
    deleted,
    moved,
    allocated.created,
    allocated.more,
    ids,
  );
  return { problems, targets, allocated, batch };
}

/** The plan of `rawOps`, the recipe ops at `skipped` left out, or every problem it has. */
function planOps(input: BatchInput, rawOps: readonly unknown[], skipped: ReadonlySet<number>): PlanResult {
  const { problems, targets, allocated, batch } = prepare(input, rawOps, skipped);
  const edits: { readonly op: ParsedOp; readonly type: EntityType; readonly edit: (draft: Draft) => void }[] =
    [];
  // Line ops validate last, each on the rule a patch and the line ops before it leave.
  const lineOpsLast = [...targets].sort((a, b) => Number(isLineOp(a.op.op)) - Number(isLineOp(b.op.op)));
  for (const { op, type, id } of lineOpsLast) {
    const validation = validateOp(HANDLERS[type], op, id, batch);
    if (validation === undefined) continue;
    if (validation.ok) edits.push({ op, type, edit: validation.apply });
    else problems.push(...validation.problems);
  }
  for (const check of batch.deferred) problems.push(...check());
  if (problems.length > 0) return { ok: false, problems };

  const order = (type: EntityType): number => ENTITY_TYPES.indexOf(type);
  const sorted = [...edits].sort(
    (a, b) =>
      PHASES[a.op.op] - PHASES[b.op.op] ||
      (a.op.op === 'create' ? order(a.type) - order(b.type) : 0) ||
      a.op.index - b.op.index,
  );
  const names = new Map([...allocated.names].map(([name, entry]) => [name, entry.id]));
  const labels = labelStep(batch);
  // A check's mark reads the map as every other op leaves it, so it marks the warnings they raise.
  const marks = sorted.filter(({ type }) => type === 'check').map(({ edit }) => edit);
  const writes = sorted.filter(({ type }) => type !== 'check').map(({ edit }) => edit);
  const notes = (draft: Draft) =>
    draft.notes.push(...emptiedGroupNotes(draft, batch), ...missionNotes(batch, draft));
  const ordered = [...writes, ...(labels === null ? [] : [labels]), notes, ...marks];
  return { ok: true, plan: { edits: ordered, names, created: allocated.created, expansions: [] } };
}

/**
 * The plan of a call's ops, every problem it has otherwise. A recipe op stands for the plain ops the
 * editor's recipe writes, appended after the call's own ops: it reads its parameters against the plain
 * ops and the recipes before it, and a problem of one of its ops is told at its path under `expanded`.
 */
export function planBatch(input: BatchInput, rawOps: readonly unknown[]): PlanResult {
  const recipes = rawOps.flatMap((raw, index) => (isRecipeOp(raw) ? [index] : []));
  if (recipes.length === 0) return planOps(input, rawOps, NO_RECIPES);
  if (recipes.length > MAX_RECIPE_OPS) return { ok: false, problems: [tooManyRecipes(recipes.length)] };
  const skipped = new Set(recipes);
  const problems: Problem[] = [];
  const expansions: Expansion[] = [];
  const failed: string[] = [];
  let total = rawOps.length - recipes.length;
  for (const index of recipes) {
    const raw = rawOps[index];
    if (!isRecipeOp(raw)) continue;
    const before = [...rawOps, ...expansions.flatMap(({ ops }) => ops)];
    const expanded = expandRecipe(raw, index, prepare(input, before, skipped).batch);
    if (expanded.ok) {
      expansions.push(expanded.expansion);
      total += expanded.expansion.ops.length;
      if (total > MAX_BATCH_OPS) return { ok: false, problems: [tooManyOps(total, true)] };
    } else {
      problems.push(...expanded.problems);
      failed.push(`"${partsPrefix(raw, index)}_`);
    }
  }
  const planned = planOps(input, [...rawOps, ...expansions.flatMap(({ ops }) => ops)], skipped);
  if (planned.ok && problems.length === 0) return { ok: true, plan: { ...planned.plan, expansions } };
  // A $name of a part a refused recipe would have made is told by that recipe's refusal.
  const own = planned.ok
    ? []
    : planned.problems.filter(
        (each) => each.code !== 'unknownName' || !failed.some((prefix) => each.message.includes(prefix)),
      );
  return {
    ok: false,
    problems: [...problems, ...own.map((each) => underRecipe(each, rawOps.length, expansions))],
  };
}

const NO_RECIPES: ReadonlySet<number> = new Set();

/** `found` told at its recipe op where it is about an op a recipe expanded into. */
function underRecipe(found: Problem, count: number, expansions: readonly Expansion[]): Problem {
  const [ops, index, ...rest] = found.path ?? [];
  if (ops !== 'ops' || typeof index !== 'number' || index < count) return found;
  let first = count;
  for (const expansion of expansions) {
    if (index < first + expansion.ops.length)
      return { ...found, path: ['ops', expansion.index, 'expanded', index - first, ...rest] };
    first += expansion.ops.length;
  }
  return found;
}
