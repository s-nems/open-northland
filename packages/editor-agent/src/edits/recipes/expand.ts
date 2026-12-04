import type { FolderChoice, RecipeEdit } from '@open-northland/editor/rules';
import type { FolderId } from '@open-northland/map-format';
import { nearestWords } from '../../words/index.js';
import type { Batch } from '../batch.js';
import { BATCH_NAME, isRecord } from '../envelope.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { type JsonOp, opsOf } from './plain-ops.js';
import { boolean, objectOf, type ReadContext, type Reader, reader, ref } from './read.js';
import { label } from './shapes.js';
import { type Stub, stubbed } from './stub.js';
import {
  type Labels,
  paramKey,
  RECIPE_DEFS,
  RECIPE_NAMES,
  RECIPE_OP,
  REFUSED_RECIPES,
  type RecipeName,
} from './table.js';

/** The keys a recipe op takes. */
export const RECIPE_KEYS = ['op', 'recipe', 'params', 'folder', 'labels', 'as', 'expand'] as const;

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

/** The call's ops with each recipe op in place of the plain ops it stands for. */
export function plainOps(rawOps: readonly unknown[], expansions: readonly Expansion[]): unknown[] {
  const by = new Map<number, readonly unknown[]>(
    expansions.map((expansion) => [expansion.index, expansion.ops]),
  );
  return rawOps.flatMap((raw, index): readonly unknown[] => by.get(index) ?? [raw]);
}
