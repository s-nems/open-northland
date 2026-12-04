import type { MapContent } from '@open-northland/editor/model';
import {
  type FolderChoice,
  type RecipeEdit,
  type Referent,
  replaceReferents,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type BriefingDocument,
  type ConditionLine,
  type FolderId,
  GOAL_FIELDS,
  type Page,
  type Place,
  RESULT_FIELDS,
  type Rule,
  type ScriptDocument,
  type TextId,
  type TextsDocument,
} from '@open-northland/map-format';
import { foldedRepeat } from '../../script/index.js';
import { nearestWords } from '../../words/index.js';
import type { Batch, BatchName } from '../batch.js';
import { BATCH_NAME, isRecord } from '../envelope.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { boolean, objectOf, type ReadContext, type Reader, reader, ref } from './read.js';
import { label, ruleAsWritten } from './shapes.js';
import {
  type Labels,
  paramKey,
  RECIPE_DEFS,
  RECIPE_NAMES,
  RECIPE_OP,
  REFUSED_RECIPES,
  type RecipeName,
} from './table.js';

const RECIPE_KEYS = ['op', 'recipe', 'params', 'folder', 'labels', 'as', 'expand'] as const;

export type JsonOp = Readonly<Record<string, unknown>>;

/** The plain ops one recipe op stands for, and whether it asked to be answered as them. */
export interface Expansion {
  /** The recipe op's index in the call. */
  readonly index: number;
  readonly ops: readonly JsonOp[];
  readonly expand: boolean;
}

export const isRecipeOp = (raw: unknown): raw is Readonly<Record<string, unknown>> =>
  isRecord(raw) && raw.op === RECIPE_OP;

export type Expanded =
  | { readonly ok: true; readonly expansion: Expansion }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The prefix the parts of recipe op `index` are named under where it gives no `as`. */
export const partsPrefix = (raw: Readonly<Record<string, unknown>>, index: number): string =>
  typeof raw.as === 'string' && BATCH_NAME.test(raw.as) ? raw.as : `$recipe${index}`;

/** What the editor's recipe writes for recipe op `raw` at `index`, run on the scope as `batch` holds it
 *  with a stand-in for each thing of the batch the op names by $name. */
export type RecipeWrite =
  | { readonly ok: true; readonly edit: RecipeEdit; readonly stub: Stub; readonly expand: boolean }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The plain ops recipe op `raw` at `index` writes over what `batch` holds, or why it writes none. */
export function expandRecipe(raw: Readonly<Record<string, unknown>>, index: number, batch: Batch): Expanded {
  const written = recipeWrite(raw, index, batch);
  if (!written.ok) return written;
  const ops = opsOf(written.edit, written.stub, partsPrefix(raw, index));
  return { ok: true, expansion: { index, ops, expand: written.expand } };
}

export function recipeWrite(
  raw: Readonly<Record<string, unknown>>,
  index: number,
  batch: Batch,
): RecipeWrite {
  const path: JsonPath = ['ops', index];
  const context: ReadContext = { batch, problems: [], named: new Map() };
  const read = objectOf(raw, path, context, RECIPE_KEYS, (fields) => {
    const name = fields.need('recipe', recipeName);
    if (name === undefined) return undefined;
    const def = RECIPE_DEFS[name];
    fields.maybe('as', batchName, null);
    const folder = fields.maybe('folder', ref('folder', 'a folder id "f<n>" or $name'), null);
    const labels = fields.maybe('labels', labelsOf(def.labels), def.labels);
    const expand = fields.maybe('expand', boolean, false);
    if (folder === undefined || labels === undefined || expand === undefined) return undefined;
    const keys = Object.keys(def.params).map(paramKey);
    const params = reader(`the parameters {${keys.join(', ')}}`, (value, at, own) =>
      objectOf(value, at, own, keys, (each) => def.read(each, labels)),
    );
    const run = fields.need('params', params);
    if (run === undefined) return undefined;
    // A folder id carries the folder prefix.
    const into: FolderChoice = folder === null ? def.folder : { held: folder as FolderId };
    return { name, run, into, expand };
  });
  if (read === undefined) return { ok: false, problems: context.problems };
  try {
    const stub = stubbed(batch, context.named);
    const edit = read.run(stub.map, batch.scope, read.into);
    if (edit.refused !== null)
      return { ok: false, problems: [refusedProblem(path, read.name, edit.refused)] };
    return { ok: true, edit, stub, expand: read.expand };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    const message = `${error.message.replace(/^rules: /, '')}.`;
    return { ok: false, problems: [problem([...path, 'params'], 'invalidValue', message)] };
  }
}

const recipeName: Reader<RecipeName> = reader(
  `a recipe name search_catalogue lists in "recipes": ${RECIPE_NAMES.join(', ')}`,
  (raw, path, context) => {
    const known = RECIPE_NAMES.find((name) => name === raw);
    if (known !== undefined) return known;
    const refused = typeof raw === 'string' ? REFUSED_RECIPES[raw] : undefined;
    const message =
      refused !== undefined
        ? `got "${raw}". The op does not run it: ${refused}.`
        : `got ${sent(raw)}. recipe takes one of ${RECIPE_NAMES.join(', ')}${
            typeof raw === 'string' ? `; nearest: ${nearestWords(raw, RECIPE_NAMES).join(', ')}` : ''
          }.`;
    context.problems.push(
      problem(path, refused === undefined ? 'unknownRecipe' : 'unwritableRecipe', message),
    );
    return undefined;
  },
);

const batchName: Reader<string> = reader(
  '"$" and a letter, then letters, digits or "_"',
  (raw, path, context) => {
    if (typeof raw === 'string' && BATCH_NAME.test(raw)) return raw;
    const message = `got ${sent(raw)}. as takes a $name its parts are named after: "$raid" names them "$raid_rule1", "$raid_point1" and so on.`;
    context.problems.push(problem(path, 'badName', message));
    return undefined;
  },
);

/** The labels a recipe op gives, each over the recipe's own default. */
function labelsOf(defaults: Labels): Reader<Labels> {
  const keys = Object.keys(defaults);
  return reader(`{${keys.map((key) => `"${key}"?`).join(', ')}}`, (raw, path, context) =>
    objectOf(raw, path, context, keys, (fields) => {
      const given: Record<string, string> = {};
      for (const key of keys) {
        const value = fields.maybe(key, label, defaults[key] ?? '');
        if (value === undefined) return undefined;
        given[key] = value;
      }
      return given;
    }),
  );
}

/** Why the editor's recipe wrote nothing. */
function refusedProblem(path: JsonPath, name: RecipeName, why: string): Problem {
  switch (why) {
    case 'listFull':
    case 'noFreeId':
    case 'noFreeSlot':
      return problem(path, why, `${name} needs room the scope has no more of (${why}).`);
    default:
      return problem(
        [...path, 'params'],
        'invalidValue',
        `${name} wrote nothing: what it names went or does not fit (${why}).`,
      );
  }
}

/** The map a recipe runs on: the scope with a stand-in for each thing of the batch its parameters name
 *  by $name, so the recipe takes it as held; and the $name each stand-in's id stands for. */
export interface Stub {
  readonly map: MapContent;
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
  readonly names: ReadonlyMap<string, string>;
}

function stubbed(batch: Batch, named: ReadonlyMap<string, BatchName>): Stub {
  let { script, texts, briefing } = batch.documents;
  const main = batch.map.meta.language;
  for (const [id, entry] of named) {
    const op = batch.ops[entry.op];
    const value = op !== null && op !== undefined && op.op === 'create' && isRecord(op.value) ? op.value : {};
    const own = typeof value.label === 'string' ? { label: value.label } : {};
    switch (entry.type) {
      case 'point':
      case 'area':
      case 'square': {
        const place = {
          id,
          kind: entry.type,
          hx: 0,
          hy: 0,
          ...(entry.type === 'point' ? {} : { range: 0 }),
          ...own,
        };
        // A stand-in place takes the id the batch gives it.
        script = { ...script, places: [...script.places, place as Place] };
        break;
      }
      case 'group': {
        const number = Math.max(0, ...script.groups.map((each) => each.number)) + 1;
        const group = { id, kind: entry.kind ?? 'people', number, ...own };
        script = { ...script, groups: [...script.groups, group as ScriptDocument['groups'][number]] };
        break;
      }
      case 'tribute': {
        const slot = Math.max(0, ...script.tributes.map((each) => each.slot)) + 1;
        const tribute = { id, slot, ...own };
        script = { ...script, tributes: [...script.tributes, tribute as ScriptDocument['tributes'][number]] };
        break;
      }
      case 'folder':
        script = { ...script, folders: [...script.folders, { id: id as FolderId, rules: [], ...own }] };
        break;
      case 'rule': {
        const [first, ...rest] = script.folders;
        if (first !== undefined)
          script = {
            ...script,
            folders: [{ ...first, rules: [...first.rules, ruleAsWritten(value, id)] }, ...rest],
          };
        break;
      }
      case 'text':
        // A text id carries the text prefix.
        texts = { ...texts, texts: { ...texts.texts, [id as TextId]: { [main]: id } } };
        break;
      case 'page':
        briefing = { ...briefing, pages: [...briefing.pages, { id, label: id, layout: [] } as Page] };
        break;
      default:
        break;
    }
  }
  const scope = { ...scopeOfBatch(batch), script, texts, briefing };
  const map: MapContent =
    batch.scope === null
      ? { ...batch.map, main: scope }
      : { ...batch.map, subMaps: new Map(batch.map.subMaps).set(batch.scope, scope) };
  const names = new Map([...named].map(([id, entry]) => [id, entry.name]));
  return { map, script, texts, briefing, names };
}

const scopeOfBatch = (batch: Batch) =>
  batch.scope === null ? batch.map.main : (batch.map.subMaps.get(batch.scope) ?? batch.map.main);

/** The kinds of part a recipe writes, by the word its $names take. */
type PartWord = 'folder' | 'point' | 'area' | 'square' | 'group' | 'tribute' | 'text' | 'page' | 'rule';

/** The plain ops that write what `edit` writes over `stub`, each new part named `<prefix>_<word><n>`. */
function opsOf(edit: RecipeEdit, stub: Stub, prefix: string): JsonOp[] {
  const { script, texts, briefing } = documentsOf(edit, stub);
  const names = new Map(stub.names);
  const counts = new Map<PartWord, number>();
  const name = (id: string, word: PartWord): string => {
    const n = (counts.get(word) ?? 0) + 1;
    counts.set(word, n);
    const made = `${prefix}_${word}${n}`;
    names.set(id, made);
    return made;
  };
  const ops: JsonOp[] = [];
  const before = new Set(stub.script.folders.map((folder) => folder.id));
  const folder = script.folders.find((each) => !before.has(each.id));
  if (folder !== undefined) {
    const as = name(folder.id, 'folder');
    ops.push({
      op: 'create',
      type: 'folder',
      as,
      value: folder.label === undefined ? {} : { label: folder.label },
    });
  }
  for (const place of added(stub.script.places, script.places)) {
    const value = {
      node: `${place.hx},${place.hy}`,
      ...(place.kind === 'point' ? {} : { range: place.range }),
      ...(place.label === undefined ? {} : { label: place.label }),
    };
    ops.push({ op: 'create', type: place.kind, as: name(place.id, place.kind), value });
  }
  for (const group of added(stub.script.groups, script.groups)) {
    const value = { kind: group.kind, ...(group.label === undefined ? {} : { label: group.label }) };
    ops.push({ op: 'create', type: 'group', as: name(group.id, 'group'), value });
  }
  for (const tribute of added(stub.script.tributes, script.tributes)) {
    const value = tribute.label === undefined ? {} : { label: tribute.label };
    ops.push({ op: 'create', type: 'tribute', as: name(tribute.id, 'tribute'), value });
  }
  for (const [id, words] of Object.entries(texts.texts)) {
    if (stub.texts.texts[id as TextId] !== undefined || words === undefined) continue;
    ops.push({ op: 'create', type: 'text', as: name(id, 'text'), value: words });
  }
  const swap = (referent: Referent): Referent | undefined =>
    typeof referent === 'string' ? names.get(referent) : undefined;
  for (const page of added(stub.briefing.pages, briefing.pages)) {
    const as = name(page.id, 'page');
    const layout = 'layout' in page ? page.layout.map((block) => named(block, names)) : [];
    ops.push({ op: 'create', type: 'page', as, value: { label: page.label, layout } });
  }
  for (const unit of script.units) {
    const was = stub.script.units.find((each) => each.id === unit.id);
    const group = 'group' in unit ? unit.group : undefined;
    const had = was !== undefined && 'group' in was ? was.group : undefined;
    if (group !== undefined && group !== had)
      ops.push({ op: 'patch', type: 'unit', id: unit.id, value: { group: names.get(group) ?? group } });
  }
  const rules = new Map(
    script.folders.flatMap((each) => each.rules.map((rule) => [rule.id, each.id] as const)),
  );
  const created = edit.rules.map((id) => [id, name(id, 'rule')] as const);
  for (const [id, as] of created) {
    const rule = script.folders.flatMap((each) => each.rules).find((each) => each.id === id);
    const home = rules.get(id);
    if (rule === undefined || home === undefined)
      throw new Error(`apply_edits: the recipe wrote no rule ${id}`);
    ops.push({ op: 'create', type: 'rule', as, value: ruleValue(rule, names.get(home) ?? home, swap) });
  }
  return ops;
}

/** The documents `edit` leaves, each checked to add parts only, as the ops above write them. */
function documentsOf(edit: RecipeEdit, stub: Stub) {
  let script = stub.script;
  let briefing = stub.briefing;
  let texts = stub.texts;
  for (const swap of edit.edit.swaps) {
    if (swap.document === 'script') script = swap.next;
    else if (swap.document === 'briefing') briefing = swap.next;
    else if (swap.document === 'textRecords') {
      const records = { ...texts.texts };
      for (const [id, change] of swap.records) {
        if (change.before !== undefined || change.after === undefined)
          throw new Error(`apply_edits: a recipe rewrote text ${id}, which its ops do not write`);
        records[id] = change.after;
      }
      texts = { ...texts, texts: records };
    } else throw new Error(`apply_edits: a recipe wrote the ${swap.document} document`);
  }
  return { script, texts, briefing };
}

/** The rows `next` adds to `base`, which it keeps in front as they were. */
function added<Row extends { readonly id: string }>(base: readonly Row[], next: readonly Row[]): Row[] {
  if (base.some((row, at) => next[at] !== row)) throw new Error('apply_edits: a recipe rewrote a stored row');
  return next.slice(base.length);
}

/** `block` with each text it names by its $name. */
function named(block: Readonly<Record<string, unknown>>, names: ReadonlyMap<string, string>): JsonOp {
  return Object.fromEntries(
    Object.entries(block).map(([key, value]) => [
      key,
      typeof value === 'string' ? (names.get(value) ?? value) : value,
    ]),
  );
}

/** A rule create's value for `rule`, its folder `folder` and each id of its lines by `swap`. */
function ruleValue(rule: Rule, folder: string, swap: (referent: Referent) => Referent | undefined): JsonOp {
  const { repeat, conditions } = foldedRepeat(rule);
  const goal = rule.objective === undefined ? undefined : swap(rule.objective);
  return {
    ...(rule.label === undefined ? {} : { label: rule.label }),
    folder,
    active: rule.active === true,
    visible: rule.visible === true,
    ...(rule.objective === undefined ? {} : { objective: goal ?? rule.objective }),
    ...(rule.skip === true ? { skip: true } : {}),
    ...(rule.require === 'all' ? {} : { require: rule.require }),
    ...(repeat === false ? {} : { repeat }),
    conditions: conditions.map((line: ConditionLine) => replaceReferents(line, GOAL_FIELDS[line.kind], swap)),
    actions: rule.actions.map((line: ActionLine) => replaceReferents(line, RESULT_FIELDS[line.kind], swap)),
  };
}

/** The call's ops with each recipe op in place of the plain ops it stands for. */
export function plainOps(rawOps: readonly unknown[], expansions: readonly Expansion[]): unknown[] {
  const by = new Map<number, readonly unknown[]>(
    expansions.map((expansion) => [expansion.index, expansion.ops]),
  );
  return rawOps.flatMap((raw, index): readonly unknown[] => by.get(index) ?? [raw]);
}
