import { type ScriptDocument, Start } from '@open-northland/map-format';
import { isStartList, START_LISTS, type StartList, settingEtag } from '../../players/index.js';
import type { Batch } from '../batch.js';
import { whoNameProblem } from '../content-names.js';
import { unknownKeys } from '../envelope.js';
import type { EntityHandler, OpHandler } from '../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { valuePath } from '../things.js';
import { contentIn } from '../units/value.js';
import { seatProblem } from './seats.js';

/** The key of a start list's value: `{"rows": [...]}`. */
const ROWS = 'rows';

/** The content field of a paper or ban row, and the pool it names; the people and the identity a row
 *  names are checked as a figure's. */
const CONTENT_FIELDS = [
  { field: 'houseType', pool: 'buildings', shown: 'houseType' },
  { field: 'good', pool: 'goods', shown: 'good' },
] as const;

const listOf = (id: string): StartList => {
  if (!isStartList(id)) throw new Error(`apply_edits: no start list ${id}`);
  return id;
};

/** The seats and content names the rows of a list name, checked against the scope and the pack. */
function rowProblems(rows: readonly object[], path: JsonPath, batch: Batch): Problem[] {
  const problems: Problem[] = [];
  const { names } = batch.ports.content;
  for (const [at, row] of rows.entries()) {
    const fields: Readonly<Record<string, unknown>> = { ...row };
    if ('seat' in fields) {
      const found = seatProblem(batch.documents.script, fields.seat, [...path, at, 'seat']);
      if (found !== null) problems.push(found);
    }
    for (const { field, pool, shown } of CONTENT_FIELDS) {
      if (!(field in fields)) continue;
      const checked = contentIn(fields[field], names[pool], shown, [...path, at, field], batch);
      if (!checked.ok) problems.push(...checked.problems);
    }
    const who = whoNameProblem(fields, [...path, at], batch.ports.content);
    if (who !== null) problems.push(who);
  }
  return problems;
}

/** The rows a replace writes, as the format stores them, or why they are refused. */
function rowsOf(
  list: StartList,
  value: Readonly<Record<string, unknown>>,
  index: number,
  batch: Batch,
): { readonly rows: readonly object[] } | { readonly problems: readonly Problem[] } {
  const path = valuePath(index);
  const keys = unknownKeys(value, [ROWS], path);
  if (keys.length > 0) return { problems: keys };
  const written = value[ROWS];
  const rowsPath = [...path, ROWS];
  if (!Array.isArray(written))
    return {
      problems: [
        problem(
          rowsPath,
          'missingField',
          `got ${sent(written)}. A start list is {"rows": [...]}, the whole list.`,
        ),
      ],
    };
  const parsed = Start.shape[list].safeParse(written);
  if (!parsed.success)
    return {
      problems: parsed.error.issues.map((issue) => {
        const keys = issue.path.filter((key): key is string | number => typeof key !== 'symbol');
        return problem([...rowsPath, ...keys], 'invalidValue', `${issue.message.replace(/\.$/u, '')}.`);
      }),
    };
  const problems = rowProblems(parsed.data, rowsPath, batch);
  return problems.length > 0 ? { problems } : { rows: parsed.data };
}

const withList = (script: ScriptDocument, list: StartList, rows: readonly object[]): ScriptDocument =>
  ({ ...script, start: { ...script.start, [list]: rows } }) as ScriptDocument;

const replace: OpHandler<'replace'> = {
  validate(op, id, batch) {
    const list = listOf(id);
    const parsed = rowsOf(list, op.value, op.index, batch);
    if ('problems' in parsed) return { ok: false, problems: parsed.problems };
    return {
      ok: true,
      apply(draft) {
        const same = JSON.stringify(draft.script.start[list]) === JSON.stringify(parsed.rows);
        if (!same) {
          draft.script = withList(draft.script, list, parsed.rows);
          draft.parts.add('seats');
        }
        draft.touched.push({ type: 'start', id, change: same ? 'unchanged' : 'replaced' });
      },
    };
  },
};

/** The start's papers, bans and weather, each list replaced whole with `{"rows": [...]}`. */
export const START_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: () => new Map(START_LISTS.map((list) => [list, { id: list }])),
  missing: (id) => ({
    code: 'unknownId',
    message: `got "${id}". The start's lists are ${START_LISTS.join(', ')}.`,
  }),
  etag: ({ script }, id) => settingEtag(script.start[listOf(id)]),
  current: ({ script }, id) => JSON.stringify({ rows: script.start[listOf(id)] }),
  summary: (id, _touches, draft) => {
    const rows = draft.script.start[listOf(id)];
    return `start ${id}: ${rows.length} rows ${JSON.stringify(rows)} | etag ${settingEtag(rows)}`;
  },
  ops: { replace },
};
