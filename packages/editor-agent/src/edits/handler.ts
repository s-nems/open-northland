import type { SubMapId } from '@open-northland/data';
import type { Finding } from '@open-northland/editor/check';
import {
  type EditableMeta,
  type EditorDocument,
  type MapContent,
  type ModelPart,
  type ScopeDocuments,
  scopeOf,
} from '@open-northland/editor/model';
import type { ListedLine } from '@open-northland/editor/rules';
import type {
  BriefingDocument,
  LINE_TARGETS,
  LineValue,
  Rule,
  ScriptDocument,
  TextsDocument,
} from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import type { RuleReading } from '../script/index.js';
import type { NamedThing } from '../words/index.js';
import type { Batch } from './batch.js';
import type { EditCode } from './codes.js';
import type { OpName, ParsedOp } from './envelope.js';
import type { Problem } from './problems.js';

/** The entity types `apply_edits` writes. */
export type EntityType =
  | 'folder'
  | 'point'
  | 'area'
  | 'square'
  | 'route'
  | 'group'
  | 'unit'
  | 'signal'
  | 'tribute'
  | 'counter'
  | 'button'
  | 'question'
  | 'text'
  | 'page'
  | 'stance'
  | 'ending'
  | 'mode'
  | 'start'
  | 'plan'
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
  /** For the last op of a batch on a seat's plan: the rows the batch wrote, by index in the plan as
   *  written, and how many stored rows it took away. */
  readonly planRows?: PlanRows;
}

export interface PlanRows {
  readonly conditions: readonly number[];
  readonly tasks: readonly number[];
  readonly removed: { readonly conditions: number; readonly tasks: number };
}

/** A scope's documents with the map-wide ones an entity of the players reads: the editor's document,
 *  which holds the ending's choice, and the meta document, which holds the mode. */
export type HandlerDocuments = ScopeDocuments & {
  readonly editor: EditorDocument;
  readonly meta: EditableMeta;
  /** Whether the scope is the main map, the only one with an ending and a mode. */
  readonly main: boolean;
};

/** The scope's documents as the batch rewrites them, op by op, and what the ops report. */
export interface Draft {
  script: ScriptDocument;
  editor: EditorDocument;
  meta: EditableMeta;
  readonly main: boolean;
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

/**
 * How the editor numbers a create's new ids: `prefix` and a number no id of `taken` carries, past the
 * largest of them, or with `slots` the lowest free below it, as a slot of the game's is. Creates of one
 * `space` (the prefix where left out) number apart from each other, whatever prefix each takes; `skip`
 * is a number never given. `count` ids where a create makes more than one. `taken` is read once per
 * space and batch.
 */
export interface NewIds {
  readonly prefix: string;
  readonly taken: () => Iterable<string>;
  readonly count?: number;
  readonly space?: string;
  readonly slots?: number;
  readonly skip?: number;
}

/** One entity type: how its ids are made and found, and the ops it takes. */
export interface EntityHandler {
  /** The target its $names stand for; none for a type no op creates. */
  readonly target?: RefTarget;
  /** The target and kind a create's $name stands for, where its value decides them: a group's kind,
   *  a place's shape. Without it a $name stands for `target`. */
  named?(op: ParsedOp): { readonly target: RefTarget; readonly kind?: string };
  /** How a create's new ids are given, read from `op`'s value where the kind decides the prefix. */
  newId(op: ParsedOp, documents: ScopeDocuments): NewIds;
  /** The stored entities of the type, by id; a check's are the warnings in `findings`. */
  stored(documents: HandlerDocuments, findings: readonly Finding[]): ReadonlyMap<string, NamedThing>;
  /** Why `id`, which names no stored entity of the type, is refused, where the type says it better than
   *  the nearest ids: a seat the scope lacks, an entity the agent may not write. */
  missing?(
    id: string,
    documents: HandlerDocuments,
  ): { readonly code: EditCode; readonly message: string } | undefined;
  /** The etag `if_match` is compared with, and the entity's JSON a stale refusal prints to retry with. */
  etag(documents: HandlerDocuments, id: string): string;
  current(documents: HandlerDocuments, id: string): string;
  /** The result's line for entity `id` as the batch left it in `draft`, from what the ops did to it.
   *  Rules and folders are written by the result itself. */
  summary?(
    id: string,
    touches: readonly Touch[],
    draft: Draft,
    reading: RuleReading,
    ports: AgentPorts,
  ): string;
  readonly ops: { readonly [Op in OpName]?: OpHandler<Op> };
}

/** `map` with the draft's documents in `scope`: the map as the batch leaves it, which a dry run's
 *  sentences and the checks a mark reads run on. */
export function draftContent(map: MapContent, scope: SubMapId | null, draft: Draft): MapContent {
  const held = scopeOf(map, scope);
  const next = { ...held, script: draft.script, texts: draft.texts, briefing: draft.briefing };
  return {
    meta: draft.meta,
    editor: draft.editor,
    main: scope === null ? next : map.main,
    subMaps: new Map([...map.subMaps].map(([id, each]) => [id, id === scope ? next : each])),
  };
}
