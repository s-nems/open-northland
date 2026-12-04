import { buildProblemReport, type Finding, intendedMark, markKey } from '@open-northland/editor/check';
import type { IntendedMark } from '@open-northland/editor/model';
import { MAX_LIST_ENTRIES } from '@open-northland/map-format';
import type { Batch } from './batch.js';
import { unknownKeys } from './envelope.js';
import type { EntityHandler, OpHandler } from './handler.js';
import { problem, sent } from './problems.js';

/** The warnings of `findings` about `scope` as the editor's check list folds them, marked or not: the
 *  findings a mark may be set on or taken from. */
function warningFindings(
  findings: readonly Finding[],
  intended: readonly IntendedMark[],
): readonly Finding[] {
  return buildProblemReport(findings, intended)
    .filter((row) => row.section === 'warning' || row.section === 'intended')
    .flatMap((row) => row.findings);
}

const ofScope = (batch: Pick<Batch, 'scope'>, findings: readonly Finding[]): readonly Finding[] =>
  findings.filter((finding) => finding.subject.subMap === batch.scope);

/** `{"op": "patch", "type": "check", "id": check, "value": {"intended": true}}`: the op that marks every
 *  warning of `check` in the call's scope intended, as a result's hint names it. */
export const intendedOp = (check: string): string =>
  JSON.stringify({ op: 'patch', type: 'check', id: check, value: { intended: true } });

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = ['ops', op.index, 'value'];
    const problems = unknownKeys(op.value, ['intended'], path);
    const { intended } = op.value;
    if (typeof intended !== 'boolean') {
      const message = `got ${sent(intended)}. intended is true to mark the check's warnings so, false to take the marks back.`;
      problems.push(
        problem([...path, 'intended'], intended === undefined ? 'missingField' : 'invalidValue', message),
      );
    }
    const findings = warningFindings(ofScope(batch, batch.findings ?? []), batch.editor.intended).filter(
      (finding) => finding.check === id,
    );
    const marks = findings.map((finding) => intendedMark(finding.check, finding.subject));
    const own = new Set(marks.map(markKey));
    const held = new Set(batch.editor.intended.map(markKey));
    const added = marks.filter((mark) => !held.has(markKey(mark)));
    if (findings.length === 0) {
      const message = `got "${id}": no warning of it fires in this scope now; get_problems lists the warnings.`;
      problems.push(problem(['ops', op.index, 'id'], 'unknownId', message));
    }
    if (intended === true && batch.editor.intended.length + added.length > MAX_LIST_ENTRIES) {
      const message = `The map keeps at most ${MAX_LIST_ENTRIES} marks; it holds ${batch.editor.intended.length}.`;
      problems.push(problem([...path, 'intended'], 'listFull', message));
    }
    if (problems.length > 0 || typeof intended !== 'boolean') return { ok: false, problems };
    return {
      ok: true,
      apply(draft) {
        const { editor } = draft;
        const next = intended
          ? [...editor.intended, ...added]
          : editor.intended.filter((mark) => !own.has(markKey(mark)));
        const changed = next.length !== editor.intended.length;
        if (changed) draft.editor = { ...editor, intended: next };
        const count = findings.length === 1 ? '1 warning' : `${findings.length} warnings`;
        const row = `${intended ? 'marked intended' : 'unmarked'}: ${count}`;
        draft.touched.push({ type: 'check', id, change: changed ? 'patched' : 'unchanged', rows: [row] });
      },
    };
  },
};

/** A check whose warnings the author marks intended, as the check list's own mark does: every warning
 *  of the check about the call's scope at once. A warning marked so leaves the warnings count. */
export const CHECK_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: [] }),
  stored: (_documents, findings) =>
    new Map(warningFindings(findings, []).map((finding) => [finding.check, { id: finding.check }])),
  etag: () => '',
  current: () => '{}',
  summary: (id, touches) => {
    const rows = touches.flatMap((touch) => touch.rows ?? []);
    return `${id} ${rows.join('; ')}`;
  },
  ops: { patch },
};
