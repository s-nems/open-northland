import { jsonFingerprint } from '@open-northland/data';
import type { ModelPart, ScopeDocuments } from '@open-northland/editor/model';
import { addRule, deleteRules, moveEdit, ownGroups, type Use, withRule } from '@open-northland/editor/rules';
import type { FolderId, RuleId, ScriptDocument } from '@open-northland/map-format';
import { etagOf, foldRule } from '../script/index.js';
import { type Batch, storedRules } from './batch.js';
import type { Draft, EntityHandler, OpHandler, OpOf, Touch, Validation } from './handler.js';
import { type JsonPath, type Problem, problem } from './problems.js';
import { type RuleBase, type RuleWrite, writtenRule } from './rule-value.js';

const RULE_PREFIX = 'r';
const RULES_PARTS: readonly ModelPart[] = ['rules'];

const opPath = (index: number, ...keys: readonly (string | number)[]): JsonPath => ['ops', index, ...keys];
const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

function record(
  draft: Draft,
  parts: readonly ModelPart[],
  touch: Touch,
  notes: readonly string[] = [],
): void {
  for (const part of parts) draft.parts.add(part);
  draft.touched.push(touch);
  draft.notes.push(...notes);
}

const readBackNotes = (id: RuleId, write: RuleWrite): string[] =>
  write.readBack === null ? [] : [`${id}: ${write.readBack.message}`];

/** The folder a create without `folder` puts its rule in: the script's last folder the batch keeps,
 *  else the first one it creates. */
function defaultFolder(batch: Batch): FolderId | undefined {
  const kept = batch.documents.script.folders.filter((folder) => !batch.deleted.has(folder.id));
  const created = [...batch.batchNames.values()].filter((entry) => entry.type === 'folder');
  // A created folder's id was allocated with the folder prefix.
  return kept.at(-1)?.id ?? (created[0]?.id as FolderId | undefined);
}

/** The folder rule `id` stands in once the batch's creates are in place. */
const folderOfIn = (script: ScriptDocument, id: RuleId): FolderId | undefined =>
  script.folders.find((folder) => folder.rules.some((rule) => rule.id === id))?.id;

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = opPath(op.index, 'value');
    const value = op.value ?? {};
    const folder = defaultFolder(batch);
    if (folder === undefined && value.folder === undefined) {
      return refused(
        problem([...path, 'folder'], 'missingField', 'The scope keeps no folder; name the one to use.'),
      );
    }
    // A rule id carries the rule prefix it was allocated with.
    const ruleId = id as RuleId;
    const base: RuleBase = { mode: 'create', folder: folder ?? ('' as FolderId) };
    const check = writtenRule(value, ruleId, base, path, batch);
    if (!check.ok) return check;
    const { write } = check;
    batch.written.set(ruleId, write.rule);
    batch.placed.set(ruleId, write.folder);
    return {
      ok: true,
      apply(draft) {
        const at = draft.script.folders.find((each) => each.id === write.folder)?.rules.length ?? 0;
        const edit = addRule(draft.script, { folder: write.folder, at });
        if (edit.rule !== ruleId) throw new Error(`apply_edits: rule ${ruleId} came out as ${edit.rule}`);
        draft.script = withRule(edit.script, ruleId, () => write.rule);
        record(
          draft,
          edit.parts,
          { type: 'rule', id: ruleId, change: 'created' },
          readBackNotes(ruleId, write),
        );
      },
    };
  },
};

/** A replace (the whole rule) or a patch (header fields) of a stored rule; one that writes the rule as
 *  stored keeps the stored object. */
function rewrite<Op extends 'replace' | 'patch'>(mode: Op): OpHandler<Op> {
  return {
    validate(op: OpOf<'replace' | 'patch'>, id, batch) {
      const stored = batch.storedRule(id);
      if (stored === undefined) return refused(problem(opPath(op.index, 'id'), 'unknownId', `got "${id}".`));
      const { rule: agent } = foldRule(stored.rule, stored.folder, batch.own());
      const ruleId = stored.rule.id;
      const check = writtenRule(
        op.value,
        ruleId,
        { mode, agent, stored: stored.rule },
        opPath(op.index, 'value'),
        batch,
      );
      if (!check.ok) return check;
      const { write } = check;
      const same = jsonFingerprint(write.rule) === jsonFingerprint(stored.rule);
      const rule = same ? stored.rule : write.rule;
      batch.written.set(ruleId, rule);
      const change = same ? 'unchanged' : mode === 'replace' ? 'replaced' : 'patched';
      return {
        ok: true,
        apply(draft) {
          draft.script = withRule(draft.script, ruleId, () => rule);
          const touch = { type: 'rule', id: ruleId, change, before: stored.rule } as const;
          record(draft, same ? [] : RULES_PARTS, touch, readBackNotes(ruleId, write));
        },
      };
    },
  };
}

/** How a refusal names a use of a rule. */
const useText = (use: Use): string =>
  use.where === 'computer'
    ? `the plan of seat ${use.seat}`
    : use.where === 'line'
      ? `${use.rule} (${use.kind})`
      : use.rule;

/** Why rule `id` cannot go with its users' lines kept: the stored rules and plans that name it and
 *  stay as stored. A rule the batch writes was checked against the deletion with its own lines. */
function usersProblem(op: OpOf<'delete'>, id: RuleId, batch: Batch): Problem[] {
  const users = batch
    .index()
    .usesOf(id)
    .filter(
      (use) => use.where === 'computer' || (!batch.deleted.has(use.rule) && !batch.written.has(use.rule)),
    );
  if (users.length === 0) return [];
  const named = [...new Set(users.map(useText))].join(', ');
  const message = `${id} is named by ${named}. Write "uses": "remove_lines" to delete those lines with it, or rewrite those rules in this batch.`;
  return [problem(opPath(op.index, 'id'), 'inUse', message)];
}

/** What the rules a deletion left without conditions now do. */
function withoutConditionsNote(script: ScriptDocument, id: RuleId): string {
  const rule = storedRules(script).get(id)?.rule;
  const fires = rule?.require === 'any' ? 'never fires' : 'fires as soon as it is on';
  return `${id} lost its last condition with the deletion and now ${fires}.`;
}

const remove: OpHandler<'delete'> = {
  validate(op, id, batch) {
    const ruleId = id as RuleId;
    const lines = op.uses === 'remove_lines' ? 'remove' : 'clear';
    if (lines === 'clear') batch.deferred.push(() => usersProblem(op, ruleId, batch));
    return {
      ok: true,
      apply(draft) {
        const before = storedRules(draft.script);
        const edit = deleteRules(draft.script, [ruleId], lines);
        draft.script = edit.script;
        const after = storedRules(edit.script);
        const changed = [...after.values()].filter(({ rule }) => before.get(rule.id)?.rule !== rule);
        record(draft, edit.parts, { type: 'rule', id: ruleId, change: 'deleted' });
        for (const { rule } of changed) {
          const previous = before.get(rule.id)?.rule;
          const touch: Touch = { type: 'rule', id: rule.id, change: 'linesRemoved' };
          draft.touched.push(previous === undefined ? touch : { ...touch, before: previous });
        }
        draft.notes.push(...edit.withoutConditions.map((user) => withoutConditionsNote(edit.script, user)));
      },
    };
  },
};

/** The folder rule `before` stands in once the batch is applied, as far as validation knows it. */
function folderOfRule(batch: Batch, before: RuleId): FolderId | undefined {
  return batch.placed.get(before) ?? batch.storedRule(before)?.folder;
}

const move: OpHandler<'move'> = {
  takesNew: true,
  validate(op, id, batch) {
    const ruleId = id as RuleId;
    const problems: Problem[] = [];
    let folder: FolderId | undefined;
    let before: RuleId | null = null;
    if (op.folder === undefined && (op.before === undefined || op.before === null)) {
      const message = 'A move names folder (to the end of it), before (in front of that rule), or both.';
      problems.push(problem(opPath(op.index, 'folder'), 'missingField', message));
    }
    if (op.folder !== undefined) {
      const at = opPath(op.index, 'folder');
      const named = batch.resolve(op.folder, 'folder', at);
      const gone = named.ok ? batch.missing(named.id, 'folder', at) : named.problem;
      if (gone !== null) problems.push(gone);
      // A folder found among the scope's folders carries the folder prefix.
      else if (named.ok) folder = named.id as FolderId;
    }
    if (typeof op.before === 'string') {
      const at = opPath(op.index, 'before');
      const named = batch.resolve(op.before, 'rule', at);
      const gone = named.ok ? batch.missing(named.id, 'rule', at) : named.problem;
      if (gone !== null) problems.push(gone);
      else if (named.ok && named.id === ruleId) {
        problems.push(problem(at, 'invalidValue', `got "${op.before}", the moved rule itself.`));
      } else if (named.ok && batch.moved.has(named.id)) {
        const message = `got "${op.before}", which this batch moves too; place rules relative to rules that stay.`;
        problems.push(problem(at, 'invalidValue', message));
      } else if (named.ok) before = named.id as RuleId;
    }
    if (problems.length > 0) return refused(...problems);
    const anchor = before;
    if (anchor !== null && folder !== undefined) {
      const wanted = folder;
      batch.deferred.push(() => {
        const holder = folderOfRule(batch, anchor);
        if (holder === undefined || holder === wanted) return [];
        const message = `got "${op.before}", which stands in ${holder}, not in ${wanted}. Leave folder out to move into its folder.`;
        return [problem(opPath(op.index, 'before'), 'invalidValue', message)];
      });
    }
    return {
      ok: true,
      apply(draft) {
        const target = folder ?? (anchor === null ? undefined : folderOfIn(draft.script, anchor));
        if (target === undefined) throw new Error(`apply_edits: rule ${anchor} has no folder`);
        if (anchor !== null && folderOfIn(draft.script, anchor) !== target) {
          throw new Error(`apply_edits: rule ${anchor} is not in ${target}`);
        }
        const edit = moveEdit(draft.script, [ruleId], { folder: target, before: anchor });
        if (edit === null) {
          record(draft, [], { type: 'rule', id: ruleId, change: 'unchanged' });
          return;
        }
        draft.script = edit.script;
        record(draft, edit.parts, { type: 'rule', id: ruleId, change: 'moved' });
      },
    };
  },
};

/** Rules: written whole by create and replace, header fields by patch, placed by move. */
export const RULE_HANDLER: EntityHandler = {
  target: 'rule',
  newId: (_op, documents) => ({ prefix: RULE_PREFIX, taken: storedRules(documents.script).keys() }),
  stored: (documents) => new Map([...storedRules(documents.script)].map(([id, { rule }]) => [id, rule])),
  etag(documents, id) {
    const stored = storedRules(documents.script).get(id);
    return stored === undefined ? '' : etagOf(stored.rule);
  },
  current(documents: ScopeDocuments, id) {
    const stored = storedRules(documents.script).get(id);
    if (stored === undefined) return '';
    return JSON.stringify(foldRule(stored.rule, stored.folder, ownGroups(documents.script)).rule);
  },
  ops: { create, replace: rewrite('replace'), patch: rewrite('patch'), delete: remove, move },
};
