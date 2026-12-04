import type { Finding } from '@open-northland/editor/check';
import type { EditorDocument, ModelPart, ScopeDocuments } from '@open-northland/editor/model';
import type { ListedLine } from '@open-northland/editor/rules';
import type {
  BriefingDocument,
  LINE_TARGETS,
  LineValue,
  Rule,
  ScriptDocument,
  TextsDocument,
} from '@open-northland/map-format';
import type { RuleReading } from '../script/index.js';
import type { NamedThing } from '../words/index.js';
import type { Batch } from './batch.js';
import type { OpName, ParsedOp } from './envelope.js';
import type { Problem } from './problems.js';

/** The entity types `apply_edits` writes. */
export type EntityType =
  | 'folder'
  | 'point'
  | 'area'
  | 'square'
  | 'group'
  | 'unit'
  | 'signal'
  | 'tribute'
  | 'text'
  | 'page'
  | 'rule'
  | 'check';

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

/** What a line op did to one line, as the result names it: the agent's index in the list as the op
 *  left it (where it was, for a removal). */
export type LineChange =
  | { readonly kind: 'set'; readonly index: number; readonly before: ListedLine; readonly after: ListedLine }
  | {
      readonly kind: 'add' | 'remove';
      readonly index: number;
      readonly line: ListedLine;
      /** For a removal: the lines of its action row that went with it, itself counted. */
      readonly count: number;
    };

export interface Touch {
  readonly type: EntityType;
  readonly id: string;
  readonly change: TouchChange;
  /** The rule a create, replace, patch or line op wrote, compared with the stored one in the result. */
  readonly before?: Rule;
  /** For `linesRemoved`: the deleted entity the removed lines named. */
  readonly naming?: string;
  /** For a line op: the lines it wrote, in order. */
  readonly lines?: readonly LineChange[];
  /** For a patch that names each change itself: one row per change, after the entity's id. */
  readonly rows?: readonly string[];
  /** For a create of several alike units: the ids it made after `id`. */
  readonly alike?: readonly string[];
}

/** The scope's documents as the batch rewrites them, op by op, and what the ops report. */
export interface Draft {
  script: ScriptDocument;
  editor: EditorDocument;
  texts: TextsDocument;
  briefing: BriefingDocument;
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
   *  may only add to the batch's `written`, `placed`, `deferred` and line draft, and allocate text ids. */
  validate(op: OpOf<Op>, id: string, batch: Batch): Validation;
}

/** One entity type: how its ids are made and found, and the ops it takes. */
export interface EntityHandler {
  /** The target its $names stand for; none for a type no op creates. */
  readonly target?: RefTarget;
  /** The target and kind a create's $name stands for, where its value decides them: a group's kind,
   *  a place's shape. Without it a $name stands for `target`. */
  named?(op: ParsedOp): { readonly target: RefTarget; readonly kind?: string };
  /** The prefix of a new id and the ids of that prefix the scope holds, read from `op`'s value where
   *  the kind decides the prefix, and how many ids the create makes where it makes more than one. */
  newId(
    op: ParsedOp,
    documents: ScopeDocuments,
  ): { readonly prefix: string; readonly taken: Iterable<string>; readonly count?: number };
  /** The stored entities of the type, by id; a check's are the warnings in `findings`. */
  stored(documents: ScopeDocuments, findings: readonly Finding[]): ReadonlyMap<string, NamedThing>;
  /** The etag `if_match` is compared with, and the entity's JSON a stale refusal prints to retry with. */
  etag(documents: ScopeDocuments, id: string): string;
  current(documents: ScopeDocuments, id: string): string;
  /** The result's line for entity `id` as the batch left it in `draft`, from what the ops did to it.
   *  Rules and folders are written by the result itself. */
  summary?(id: string, touches: readonly Touch[], draft: Draft, reading: RuleReading): string;
  readonly ops: { readonly [Op in OpName]?: OpHandler<Op> };
}
