import type { EditorDocument, ModelPart, ScopeDocuments } from '@open-northland/editor/model';
import type { LINE_TARGETS, LineValue, Rule, ScriptDocument } from '@open-northland/map-format';
import type { Batch } from './batch.js';
import type { OpName, ParsedOp } from './envelope.js';
import type { NamedThing } from './nearest.js';
import type { Problem } from './problems.js';

/** The entity types `apply_edits` writes. */
export type EntityType = 'folder' | 'rule';

/** What a line's reference field names. */
export type LineTarget = NonNullable<(typeof LINE_TARGETS)[LineValue]>;

/** What an id stands for where a field or an op takes one: a line's target, or a folder. */
export type RefTarget = LineTarget | 'folder';

/** What an op did to an entity, for the result. */
export type TouchChange =
  | 'created'
  | 'replaced'
  | 'patched'
  | 'moved'
  | 'deleted'
  | 'linesRemoved'
  | 'unchanged';

export interface Touch {
  readonly type: EntityType;
  readonly id: string;
  readonly change: TouchChange;
  /** The rule a create, replace or patch wrote, compared with the stored one in the result. */
  readonly before?: Rule;
}

/** The scope's documents as the batch rewrites them, op by op, and what the ops report. */
export interface Draft {
  script: ScriptDocument;
  editor: EditorDocument;
  readonly parts: Set<ModelPart>;
  readonly touched: Touch[];
  readonly notes: string[];
}

/** A validated op: its edit of the draft, pure but for the draft it writes; or why it is refused. */
export type Validation =
  | { readonly ok: true; readonly apply: (draft: Draft) => void }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The op `Op` of a batch. */
export type OpOf<Op extends OpName> = Extract<ParsedOp, { readonly op: Op }>;

export interface OpHandler<Op extends OpName> {
  /** Whether the op's `id` may be the $name of an entity the batch creates. */
  readonly takesNew?: true;
  /** Collects every problem of `op` on entity `id` (a new one's allocated id for a create). Pure: it
   *  may only add to the batch's `written`, `placed` and `deferred`. */
  validate(op: OpOf<Op>, id: string, batch: Batch): Validation;
}

/** One entity type: how its ids are made and found, and the ops it takes. */
export interface EntityHandler {
  /** The target its $names stand for. */
  readonly target: RefTarget;
  /** The prefix of a new id and the ids of that prefix the scope holds, read from `op`'s value where
   *  the kind decides the prefix. */
  newId(
    op: ParsedOp,
    documents: ScopeDocuments,
  ): { readonly prefix: string; readonly taken: Iterable<string> };
  /** The stored entities of the type, by id. */
  stored(documents: ScopeDocuments): ReadonlyMap<string, NamedThing>;
  /** The etag `if_match` is compared with, and the entity's JSON a stale refusal prints to retry with. */
  etag(documents: ScopeDocuments, id: string): string;
  current(documents: ScopeDocuments, id: string): string;
  readonly ops: { readonly [Op in OpName]?: OpHandler<Op> };
}
