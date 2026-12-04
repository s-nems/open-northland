import type { ModelPart } from '@open-northland/editor/model';
import { addFolder, removeFolder, setFolderLabel } from '@open-northland/editor/rules';
import type { Folder, FolderId } from '@open-northland/map-format';
import { etagOf } from '../script/index.js';
import type { Batch } from './batch.js';
import { unknownKeys } from './envelope.js';
import type { Draft, EntityHandler, OpHandler, Touch, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import { labelProblem } from './rule-value.js';
import { roomProblem } from './things.js';

const FOLDER_PREFIX = 'f';
const LABEL = 'label';
const LABEL_TEXT = 'the folder\'s name, a string; "" or null for none';

/** A folder as an agent reads and an etag covers it: id and label, not its rules. */
const headOf = ({ id, label }: Folder): { readonly id: FolderId; readonly label?: string } =>
  label === undefined ? { id } : { id, label };

const valuePath = (index: number): JsonPath => ['ops', index, 'value'];

function record(draft: Draft, parts: readonly ModelPart[], touch: Touch): void {
  for (const part of parts) draft.parts.add(part);
  draft.touched.push(touch);
}

/** The label `value` writes, checked: its keys, its type and its length; null clears it where `needed`. */
function labelOf(
  value: Readonly<Record<string, unknown>> | undefined,
  path: JsonPath,
  needed: boolean,
):
  | { readonly ok: true; readonly label: string | undefined }
  | { readonly ok: false; readonly problems: Problem[] } {
  const written = value ?? {};
  const problems = unknownKeys(written, [LABEL], path);
  const label = written[LABEL];
  const at = [...path, LABEL];
  if (label === undefined && needed)
    problems.push(problem(at, 'missingField', `label is needed: ${LABEL_TEXT}.`));
  else if (label === null && !needed)
    problems.push(problem(at, 'nullValue', `got null. Leave label out for none.`));
  else if (label !== undefined && label !== null && typeof label !== 'string') {
    problems.push(problem(at, 'invalidValue', `got ${sent(label)}. label takes ${LABEL_TEXT}.`));
  } else if (typeof label === 'string') {
    const long = labelProblem(label, at);
    if (long !== null) problems.push(long);
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, label: typeof label === 'string' ? label : undefined };
}

const create: OpHandler<'create'> = {
  validate(op, id, batch): Validation {
    const checked = labelOf(op.value, valuePath(op.index), false);
    if (!checked.ok) return checked;
    const room = roomProblem(batch, 'folder', op.index);
    if (room !== null) return { ok: false, problems: [room] };
    // A folder id carries the folder prefix it was allocated with.
    const folderId = id as FolderId;
    return {
      ok: true,
      apply(draft) {
        const added = addFolder(draft.script, draft.script.folders.length);
        if (added.folder !== folderId)
          throw new Error(`apply_edits: folder ${folderId} came out as ${added.folder}`);
        draft.script = setFolderLabel(added.script, folderId, checked.label).script;
        record(draft, added.parts, { type: 'folder', id: folderId, change: 'created' });
      },
    };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id): Validation {
    const checked = labelOf(op.value, valuePath(op.index), true);
    if (!checked.ok) return checked;
    const folderId = id as FolderId;
    return {
      ok: true,
      apply(draft) {
        const edit = setFolderLabel(draft.script, folderId, checked.label);
        const same = edit.script === draft.script;
        draft.script = edit.script;
        record(draft, same ? [] : edit.parts, {
          type: 'folder',
          id: folderId,
          change: same ? 'unchanged' : 'patched',
        });
      },
    };
  },
};

/** Why the batch would leave the scope without a folder. */
function lastFolderProblem(index: number, id: string, batch: Batch): Problem[] {
  if (batch.things('folder').size > 0) return [];
  const message = `Deleting ${id} would leave the scope without a folder; a script keeps at least one. Create one in this batch, or keep one.`;
  return [problem(['ops', index, 'id'], 'lastFolder', message)];
}

const remove: OpHandler<'delete'> = {
  validate(op, id, batch): Validation {
    batch.deferred.push(() => lastFolderProblem(op.index, id, batch));
    const folderId = id as FolderId;
    return {
      ok: true,
      apply(draft) {
        const { folders } = draft.script;
        const at = folders.findIndex((folder) => folder.id === folderId);
        const into = folders[at > 0 ? at - 1 : at + 1];
        const count = folders[at]?.rules.length ?? 0;
        const edit = removeFolder(draft.editor, draft.script, folderId);
        draft.script = edit.script;
        draft.editor = edit.editor;
        record(draft, edit.parts, { type: 'folder', id: folderId, change: 'deleted' });
        if (count > 0 && into !== undefined)
          draft.notes.push(`${folderId}'s ${count} rules joined ${into.id}.`);
      },
    };
  },
};

/** Folders: made with a label, renamed, and deleted with their rules joining the folder beside. */
export const FOLDER_HANDLER: EntityHandler = {
  target: 'folder',
  newId: (_op, documents) => ({
    prefix: FOLDER_PREFIX,
    taken: () => documents.script.folders.map((folder) => folder.id),
  }),
  stored: (documents) => new Map(documents.script.folders.map((folder) => [folder.id, folder])),
  etag(documents, id) {
    const folder = documents.script.folders.find((each) => each.id === id);
    return folder === undefined ? '' : etagOf(headOf(folder));
  },
  current(documents, id) {
    const folder = documents.script.folders.find((each) => each.id === id);
    return folder === undefined ? '' : JSON.stringify(headOf(folder));
  },
  ops: { create, patch, delete: remove },
};
