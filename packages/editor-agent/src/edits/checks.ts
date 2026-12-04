import {
  buildProblemReport,
  CHECKS,
  type Finding,
  intendedMark,
  markKey,
  type ProblemSubject,
} from '@open-northland/editor/check';
import type { IntendedMark } from '@open-northland/editor/model';
import { MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { bareId } from '../session/index.js';
import { type Batch, scopeProblem } from './batch.js';
import { unknownKeys } from './envelope.js';
import { draftContent, type EntityHandler, type OpHandler } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';

const INTENDED = 'intended';
const SUBJECTS = 'subjects';
/** How a subject names a seat: `seat 2`. */
const SEAT_SUBJECT = /^seat (\d+)$/u;

/** The editor's checks whose findings the check list may mark intended. */
const WARNING_IDS: readonly string[] = Object.entries(CHECKS)
  .filter(([, definition]) => definition.severity === 'warning')
  .map(([id]) => id);

/** The warnings of `findings` about `scope` as the editor's check list folds them, marked or not: the
 *  findings a mark may be set on or taken from. */
function warningFindings(findings: readonly Finding[], scope: Batch['scope']): readonly Finding[] {
  return buildProblemReport(findings, [])
    .filter((row) => row.section === 'warning' || row.section === 'intended')
    .flatMap((row) => row.findings)
    .filter((finding) => finding.subject.subMap === scope);
}

/** What a subject names: a thing by its id, or a seat. */
type Subject =
  | { readonly kind: 'id'; readonly id: string }
  | { readonly kind: 'seat'; readonly seat: number };

const isAbout = (subjects: readonly Subject[], { thing }: ProblemSubject): boolean =>
  subjects.some((subject) =>
    subject.kind === 'id'
      ? thing.kind === 'id' && thing.id === subject.id
      : thing.kind === 'seat' && thing.seat === subject.seat,
  );

/** ` about r12, seat 2`: the things and seats `findings` are about; nothing where one is about the
 *  whole map. */
function aboutText(findings: readonly Finding[]): string {
  const named = hintSubjects(findings);
  return named.length === 0 ? '' : ` about ${named.join(', ')}`;
}

/** Whether any of `findings` is about the whole map rather than one thing or seat. */
const aboutMap = (findings: readonly Finding[]): boolean =>
  findings.some(
    ({ subject: { thing } }) => thing.kind === 'map' || thing.kind === 'cell' || thing.kind === 'asset',
  );

/** `{"op": "patch", "type": "check", "id": check, "value": {"intended": true, "subjects": [...]}}`: the
 *  op that marks the warnings of `check` about `subjects` intended, every one of the scope without them. */
export function intendedOp(check: string, subjects: readonly string[] = []): string {
  const value = subjects.length === 0 ? { intended: true } : { intended: true, subjects };
  return JSON.stringify({ op: 'patch', type: 'check', id: check, value });
}

/** The subjects a hint marks for `findings`: the things and seats they are about, none where one is
 *  about the whole map. */
export function hintSubjects(findings: readonly Finding[]): readonly string[] {
  if (aboutMap(findings)) return [];
  return [
    ...new Set(
      findings.flatMap(({ subject: { thing } }) =>
        thing.kind === 'id' ? [thing.id] : thing.kind === 'seat' ? [`seat ${thing.seat}`] : [],
      ),
    ),
  ];
}

/** What a map-wide mark hides, which an author may not want: every warning of the check, later ones too. */
const wholeCheckText = (check: string): string =>
  `the mark is about the whole map, so it hides every ${check} warning, also ones later edits raise`;

/** The subjects an op names, or their problems: ids or $names of the scope's things, or `seat N`. */
function subjectsOf(written: unknown, path: JsonPath, batch: Batch): Subject[] | Problem[] {
  if (!Array.isArray(written) || written.length === 0 || !written.every((each) => typeof each === 'string'))
    return [
      problem(
        path,
        'invalidValue',
        `got ${sent(written)}. subjects takes ids of the things the warnings are about ("r12", "$wave", "seat 2"); leave it out to mark every warning of the check.`,
      ),
    ];
  const subjects: Subject[] = [];
  const problems: Problem[] = [];
  for (const [at, each] of written.entries()) {
    const seat = SEAT_SUBJECT.exec(each)?.[1];
    if (seat !== undefined) {
      subjects.push({ kind: 'seat', seat: Number(seat) });
      continue;
    }
    if (each.startsWith('$')) {
      const named = batch.batchNames.get(each);
      if (named === undefined)
        problems.push(
          problem([...path, at], 'unknownName', `got "${each}". No create of this batch gives it.`),
        );
      else subjects.push({ kind: 'id', id: named.id });
      continue;
    }
    const bare = bareId(batch.scope, each);
    if (!bare.ok) problems.push(scopeProblem(batch, each, [...path, at], 'reference'));
    else subjects.push({ kind: 'id', id: bare.id });
  }
  return problems.length > 0 ? problems : subjects;
}

const isProblems = (list: Subject[] | Problem[]): list is Problem[] => list.some((each) => 'code' in each);

/** What a mark op did, as its row says it: the warnings it marked or unmarked and what they are about,
 *  or why it marked nothing. */
function markRow(
  check: string,
  intended: boolean,
  { all, findings }: { readonly all: readonly Finding[]; readonly findings: readonly Finding[] },
  subjects: readonly Subject[] | null,
  full: boolean,
): string {
  if (findings.length === 0 && subjects !== null && aboutMap(all))
    return `nothing marked: its warnings are about the whole map, not one thing. Leave subjects out to mark them; ${wholeCheckText(check)}`;
  if (findings.length === 0) {
    const named = subjects === null ? '' : ' about those subjects';
    return `nothing to mark: no warning of it${named} fires once the batch is applied`;
  }
  if (full) return `nothing marked: the map keeps at most ${MAX_LIST_ENTRIES} marks`;
  const count = findings.length === 1 ? '1 warning' : `${findings.length} warnings`;
  const done = `${intended ? 'marked intended' : 'unmarked'}: ${count}${aboutText(findings)}`;
  return intended && aboutMap(findings) ? `${done}; ${wholeCheckText(check)}` : done;
}

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = ['ops', op.index, 'value'];
    const problems = unknownKeys(op.value, [INTENDED, SUBJECTS], path);
    const { intended } = op.value;
    if (typeof intended !== 'boolean') {
      const message = `got ${sent(intended)}. intended takes true to mark the check's warnings intended, or false to take the marks back.`;
      problems.push(
        problem([...path, INTENDED], intended === undefined ? 'missingField' : 'invalidValue', message),
      );
    }
    const written = op.value[SUBJECTS];
    const subjects = written === undefined ? null : subjectsOf(written, [...path, SUBJECTS], batch);
    if (subjects !== null && isProblems(subjects)) problems.push(...subjects);
    // A check the editor runs on the page is run on the batch's result; one the game's checks find
    // reads the warnings that fire now.
    const onPage = batch.checker?.ids.has(id) === true;
    const firing = warningFindings(batch.findings ?? [], batch.scope).filter(
      (finding) => finding.check === id,
    );
    if (!onPage && firing.length === 0) {
      const message = `got "${id}", which the game's checks find after a write and which raises no warning in this scope now: a batch cannot mark the warnings it raises itself. Send the mark in a call after this one; get_problems lists the warnings.`;
      problems.push(problem(['ops', op.index, 'id'], 'notMarkable', message));
    }
    if (problems.length > 0 || typeof intended !== 'boolean' || (subjects !== null && isProblems(subjects)))
      return { ok: false, problems };
    const chosen = subjects;
    return {
      ok: true,
      apply(draft) {
        const found = onPage
          ? warningFindings(
              batch.checker?.run(draftContent(batch.map, batch.scope, draft)) ?? [],
              batch.scope,
            )
          : firing;
        const all = found.filter((finding) => finding.check === id);
        const findings = all.filter((finding) => chosen === null || isAbout(chosen, finding.subject));
        const { editor } = draft;
        const marks: IntendedMark[] = findings.map((finding) => intendedMark(finding.check, finding.subject));
        const own = new Set(marks.map(markKey));
        const held = new Set(editor.intended.map(markKey));
        const added = marks.filter((mark) => !held.has(markKey(mark)));
        const full = intended && editor.intended.length + added.length > MAX_LIST_ENTRIES;
        const next = full
          ? editor.intended
          : intended
            ? [...editor.intended, ...added]
            : editor.intended.filter((mark) => !own.has(markKey(mark)));
        const changed = next.length !== editor.intended.length;
        if (changed) draft.editor = { ...editor, intended: next };
        const row = markRow(id, intended, { all, findings }, chosen, full);
        draft.touched.push({ type: 'check', id, change: changed ? 'patched' : 'unchanged', rows: [row] });
      },
    };
  },
};

/** A check whose warnings the author marks intended, as the check list's own mark does: every warning
 *  of the check about the call's scope, or those about the things `subjects` names. A mark holds a
 *  check and what its warning is about; a warning about the whole map takes a map-wide mark. */
export const CHECK_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: () => new Map(WARNING_IDS.map((id) => [id, { id }])),
  missing: (id) =>
    id in CHECKS
      ? {
          code: 'notMarkable',
          message: `got "${id}", a step before the first game rather than a warning; only warnings are marked intended.`,
        }
      : undefined,
  etag: () => '',
  current: () => '{}',
  summary: (id, touches) => {
    const rows = touches.flatMap((touch) => touch.rows ?? []);
    return `${id} ${rows.join('; ')}`;
  },
  ops: { patch },
};
