import { jsonFingerprint } from '@open-northland/data';
import type { ModelPart, ScopeDocuments } from '@open-northland/editor/model';
import {
  addRule,
  deleteRules,
  moveEdit,
  ownGroups,
  roomForRules,
  withRule,
} from '@open-northland/editor/rules';
import type { FolderId, RuleId, ScriptDocument } from '@open-northland/map-format';
import { etagOf, foldRule } from '../script/index.js';
import { type Batch, storedRules } from './batch.js';
import type { Draft, EntityHandler, OpHandler, OpOf, Touch, Validation } from './handler.js';
import { ADD_LINES, REMOVE_LINE, SET_FIELDS } from './line-ops.js';
import { type JsonPath, type Problem, problem } from './problems.js';
import { firesIdle, noActionsNote, type RuleBase, type RuleWrite, writtenRule } from './rule-value.js';
import { writeText } from './texts.js';
import { inUseProblem, scriptUsers } from './users.js';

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

/** The notes on rule `id` as `write` stores it: how it reads back, and, for a rule whose lines it
 *  writes, a rule left with conditions and no actions. */
function writeNotes(id: RuleId, write: RuleWrite, linesWritten: boolean): string[] {
  const { rule, readBack } = write;
  const idle = linesWritten && rule.actions.length === 0 && firesIdle(rule);
  return [
    ...(readBack === null ? [] : [`${id}: ${readBack.message}`]),
    ...(idle ? [noActionsNote(id, rule)] : []),
  ];
}

/** The folder a create without `folder` puts its rule in: the script's last folder the batch keeps
 *  but the one the editor wrote for the ending, which its next replace rewrites, else the first one
 *  the batch creates. */
function defaultFolder(batch: Batch): FolderId | undefined {
  const ending = batch.editor.ending.folder;
  const kept = batch.documents.script.folders.filter(
    (folder) => !batch.deleted.has(folder.id) && folder.id !== ending,
  );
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
        problem(
          [...path, 'folder'],
          'missingField',
          'The scope has no folder left; name the folder the rule goes into.',
        ),
      );
    }
    // A rule id carries the rule prefix it was allocated with.
    const ruleId = id as RuleId;
    // Every rule the batch placed before this one counts, so the room is never overstated.
    if (!roomForRules(batch.documents.script, batch.placed.size + 1))
      return refused(problem(path, 'listFull', 'The script holds as many rules as the format takes.'));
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
          writeNotes(ruleId, write, true),
        );
        for (const text of write.texts) writeText(draft, text);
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
      // Line ops of the rule beside a patch validate after it, on the patched rule.
      batch.lineDraft.script = withRule(batch.lineDraft.script, ruleId, () => rule);
      const change = same ? 'unchanged' : mode === 'replace' ? 'replaced' : 'patched';
      return {
        ok: true,
        apply(draft) {
          draft.script = withRule(draft.script, ruleId, () => rule);
          const touch = { type: 'rule', id: ruleId, change, before: stored.rule } as const;
          record(
            draft,
            same ? [] : RULES_PARTS,
            touch,
            writeNotes(ruleId, write, mode === 'replace' && !same),
          );
          for (const text of write.texts) writeText(draft, text);
        },
      };
    },
  };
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
    const path = opPath(op.index, 'id');
    batch.deferred.push(() => inUseProblem(ruleId, scriptUsers(ruleId, batch), lines === 'remove', path));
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
          const touch: Touch = { type: 'rule', id: rule.id, change: 'linesRemoved', naming: ruleId };
          draft.touched.push(previous === undefined ? touch : { ...touch, before: previous });
        }
        draft.notes.push(...edit.withoutConditions.map((user) => withoutConditionsNote(edit.script, user)));
      },
    };
  },
};

/** The rule that follows `anchor` in its folder, `moved` left out; null at the folder's end. */
function ruleAfter(script: ScriptDocument, anchor: RuleId, moved: RuleId): RuleId | null {
  const rules = script.folders.find((folder) => folder.rules.some((rule) => rule.id === anchor))?.rules ?? [];
  const rest = rules.filter((rule) => rule.id !== moved);
  return rest[rest.findIndex((rule) => rule.id === anchor) + 1]?.id ?? null;
}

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
    let after: RuleId | null = null;
    if (op.folder === undefined && typeof op.before !== 'string' && op.after === undefined) {
      const message =
        'A move names folder (to the end of it), before or after a rule (next to it), or folder with one of them.';
      problems.push(problem(opPath(op.index, 'folder'), 'missingField', message));
    }
    if (typeof op.before === 'string' && op.after !== undefined) {
      const message = 'A move names before or after, not both.';
      problems.push(problem(opPath(op.index, 'after'), 'invalidValue', message));
    }
    if (op.folder !== undefined) {
      const at = opPath(op.index, 'folder');
      const named = batch.resolve(op.folder, 'folder', at);
      const gone = named.ok ? batch.missing(named.id, 'folder', at) : named.problem;
      if (gone !== null) problems.push(gone);
      // A folder found among the scope's folders carries the folder prefix.
      else if (named.ok) folder = named.id as FolderId;
    }
    const neighbour = (written: string, key: 'before' | 'after'): RuleId | null => {
      const at = opPath(op.index, key);
      const named = batch.resolve(written, 'rule', at);
      const gone = named.ok ? batch.missing(named.id, 'rule', at) : named.problem;
      if (gone !== null) problems.push(gone);
      else if (named.ok && named.id === ruleId) {
        problems.push(problem(at, 'invalidValue', `got "${written}", which is the moved rule itself.`));
      } else if (named.ok && batch.moved.has(named.id)) {
        const message = `got "${written}", which this batch moves too; place rules relative to rules that stay.`;
        problems.push(problem(at, 'invalidValue', message));
      } else if (named.ok) return named.id as RuleId;
      return null;
    };
    if (typeof op.before === 'string') before = neighbour(op.before, 'before');
    if (op.after !== undefined) after = neighbour(op.after, 'after');
    if (problems.length > 0) return refused(...problems);
    const next = after === null ? null : { rule: after, key: 'after' as const, written: op.after };
    const named = before === null ? next : { rule: before, key: 'before' as const, written: op.before };
    const into = folder;
    batch.moves.set(ruleId, {
      op: op.index,
      folder: () => into ?? (named === null ? undefined : folderOfRule(batch, named.rule)),
    });
    if (named !== null && folder !== undefined) {
      const wanted = folder;
      batch.deferred.push(() => {
        const holder = folderOfRule(batch, named.rule);
        if (holder === undefined || holder === wanted) return [];
        const message = `got "${named.written}", which stands in ${holder}, not in ${wanted}. Leave folder out to move into its folder.`;
        return [problem(opPath(op.index, named.key), 'invalidValue', message)];
      });
    }
    return {
      ok: true,
      apply(draft) {
        const anchor = named?.rule ?? null;
        const target = folder ?? (anchor === null ? undefined : folderOfIn(draft.script, anchor));
        if (target === undefined) throw new Error(`apply_edits: rule ${anchor} has no folder`);
        if (anchor !== null && folderOfIn(draft.script, anchor) !== target) {
          throw new Error(`apply_edits: rule ${anchor} is not in ${target}`);
        }
        const place = {
          folder: target,
          before: after === null ? before : ruleAfter(draft.script, after, ruleId),
        };
        const edit = moveEdit(draft.script, [ruleId], place);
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

/** Rules: written whole by create and replace, header fields by patch, placed by move before or after a
 *  rule or at a folder's end. */
export const RULE_HANDLER: EntityHandler = {
  target: 'rule',
  newId: (_op, documents) => ({ prefix: RULE_PREFIX, taken: () => storedRules(documents.script).keys() }),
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
  ops: {
    create,
    replace: rewrite('replace'),
    patch: rewrite('patch'),
    delete: remove,
    move,
    add_lines: ADD_LINES,
    set_fields: SET_FIELDS,
    remove_line: REMOVE_LINE,
  },
};
