import { jsonFingerprint } from '@open-northland/data';
import type { EditableMeta } from '@open-northland/editor/model';
import {
  type DeathDrops,
  type GearSchedule,
  type Mode,
  switchDeathDrops,
  switchGearSchedule,
  switchMode,
} from '@open-northland/editor/rules';
import { MetaDocument, Modules, type ScriptDocument } from '@open-northland/map-format';
import type { z } from 'zod';
import {
  isWrittenModule,
  MODE,
  moduleValue,
  SIEGE,
  settingEtag,
  WRITTEN_MODULES,
  type WrittenModule,
} from '../../players/index.js';
import type { Batch } from '../batch.js';
import type { Draft, EntityHandler, HandlerDocuments, OpHandler, Validation } from '../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { valuePath } from '../things.js';
import { contentIn } from '../units/value.js';
import { seatProblem } from './seats.js';

/** The modules a scope writes: the mode only on the main map. */
const writtenIn = (main: boolean): readonly WrittenModule[] =>
  WRITTEN_MODULES.filter((name) => main || name !== MODE);

/** A module's value as the format stores it, with its defaults filled, or the format's refusals. */
type Checked =
  | { readonly ok: true; readonly value: object }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The format's issues of a value parsed under `under`, each at its path inside the value. */
function issueProblems(
  issues: readonly z.core.$ZodIssue[],
  under: readonly string[],
  path: JsonPath,
): Problem[] {
  return issues.map((issue) => {
    const keys = issue.path
      .slice(under.length)
      .filter((key): key is string | number => typeof key !== 'symbol');
    return problem([...path, ...keys], 'invalidValue', `${issue.message.replace(/\.$/u, '')}.`);
  });
}

/** Where the meta document holds the mode. */
const MODE_PATH = ['listing', MODE] as const;

/** The mode `value` as the meta document takes it, and not of the map itself. */
function checkedMode(value: object, meta: EditableMeta, path: JsonPath): Checked {
  const parsed = MetaDocument.safeParse({ ...meta, listing: { ...meta.listing, mode: value } });
  const issues = parsed.success
    ? []
    : parsed.error.issues.filter((issue) => MODE_PATH.every((key, at) => issue.path[at] === key));
  if (issues.length > 0) return { ok: false, problems: issueProblems(issues, MODE_PATH, path) };
  const mode = parsed.success ? parsed.data.listing.mode : undefined;
  if (mode === undefined) return { ok: true, value };
  if (mode.of === meta.header.map)
    return {
      ok: false,
      problems: [problem([...path, 'of'], 'invalidValue', `got "${mode.of}", this map itself.`)],
    };
  return { ok: true, value: mode };
}

/** The seats, goods and texts a gear schedule or death drops module names, checked against the scope. */
function namesProblems(name: WrittenModule, value: object, path: JsonPath, batch: Batch): Problem[] {
  const { script } = batch.documents;
  const problems: Problem[] = [];
  const seats =
    name === 'deathDrops'
      ? (value as DeathDrops).withheldSeats
      : name === 'gearSchedule'
        ? (value as GearSchedule).seats
        : [];
  const seatsKey = name === 'deathDrops' ? 'withheldSeats' : 'seats';
  for (const [at, seat] of seats.entries()) {
    const found = seatProblem(script, seat, [...path, seatsKey, at]);
    if (found !== null) problems.push(found);
  }
  if (name !== 'gearSchedule') return problems;
  const goods = batch.ports.content.names.goods;
  const good = (written: string, at: JsonPath) => {
    const checked = contentIn(written, goods, 'good', at, batch);
    if (!checked.ok) problems.push(...checked.problems);
  };
  const text = (written: string, at: JsonPath) => {
    const resolved = batch.resolve(written, 'text', at);
    const found = resolved.ok ? batch.missing(resolved.id, 'text', at) : resolved.problem;
    if (found !== null) problems.push(found);
  };
  for (const [at, step] of (value as GearSchedule).steps.entries()) {
    const stepPath = [...path, 'steps', at];
    for (const [grantAt, grant] of (step.grants ?? []).entries())
      for (const [goodAt, written] of grant.goods.entries())
        good(written, [...stepPath, 'grants', grantAt, 'goods', goodAt]);
    for (const [upAt, upgrade] of (step.weaponUpgrades ?? []).entries()) {
      good(upgrade.from, [...stepPath, 'weaponUpgrades', upAt, 'from']);
      good(upgrade.to, [...stepPath, 'weaponUpgrades', upAt, 'to']);
    }
    if (step.notice !== undefined) {
      text(step.notice.title, [...stepPath, 'notice', 'title']);
      if (step.notice.description !== undefined)
        text(step.notice.description, [...stepPath, 'notice', 'description']);
    }
  }
  return problems;
}

/** Module `name` holding `value`, checked by the format and against the scope. */
function checked(name: WrittenModule, value: object, path: JsonPath, batch: Batch): Checked {
  if (name === MODE) return checkedMode(value, batch.meta, path);
  const parsed = Modules.safeParse({ [name]: value });
  if (!parsed.success) return { ok: false, problems: issueProblems(parsed.error.issues, [name], path) };
  const stored: object | undefined = parsed.data[name];
  if (stored === undefined)
    return { ok: false, problems: [problem(path, 'invalidValue', `got ${sent(value)}.`)] };
  const problems = namesProblems(name, stored, path, batch);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: stored };
}

/** `draft` with module `name` off, then on with `value` where given, through the editor's switches. */
function switched(draft: Draft, name: WrittenModule, value: object | null): void {
  if (name === MODE) {
    const off = switchMode(draft.script, draft.meta, null);
    const edit = value === null ? off : switchMode(draft.script, off.meta, value as Mode);
    draft.meta = edit.meta;
    for (const part of edit.parts) draft.parts.add(part);
    return;
  }
  const switchOf = (script: ScriptDocument, next: object | null) =>
    name === 'gearSchedule'
      ? switchGearSchedule(script, next as GearSchedule | null)
      : switchDeathDrops(script, next as DeathDrops | null);
  const off = switchOf(draft.script, null);
  const edit = value === null ? off : switchOf(off.script, value);
  draft.script = edit.script;
  for (const part of edit.parts) draft.parts.add(part);
}

function writing(
  name: WrittenModule,
  id: string,
  value: object | null,
  change: 'replaced' | 'patched' | 'deleted',
): Validation {
  return {
    ok: true,
    apply(draft) {
      const before = moduleValue(draft, name);
      const same = jsonFingerprint(before ?? null) === jsonFingerprint(value);
      if (!same) switched(draft, name, value);
      draft.touched.push({ type: 'module', id, change: same ? 'unchanged' : change });
    },
  };
}

const moduleName = (id: string): WrittenModule => {
  if (!isWrittenModule(id)) throw new Error(`apply_edits: no module ${id}`);
  return id;
};

const replace: OpHandler<'replace'> = {
  validate(op, id, batch) {
    const name = moduleName(id);
    const result = checked(name, op.value, valuePath(op.index), batch);
    return result.ok ? writing(name, id, result.value, 'replaced') : { ok: false, problems: result.problems };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const name = moduleName(id);
    const current = moduleValue({ script: batch.documents.script, meta: batch.meta }, name);
    const path = valuePath(op.index);
    if (current === undefined) {
      const message = `${name} is off; a replace with its whole value switches it on.`;
      return { ok: false, problems: [problem(path, 'invalidValue', message)] };
    }
    const result = checked(name, { ...current, ...op.value }, path, batch);
    return result.ok ? writing(name, id, result.value, 'patched') : { ok: false, problems: result.problems };
  },
};

const remove: OpHandler<'delete'> = {
  validate(_op, id) {
    return writing(moduleName(id), id, null, 'deleted');
  },
};

const NOT_WRITTEN = `The siege is a converted original's module; read_players shows it, apply_edits does not write it.`;

/** The modules of the editor's Mechaniki tab: gear handed out over time, fallen characters that drop
 *  nothing, and on the main map the mode. A replace switches one on or rewrites it, a delete switches
 *  it off. */
export const MODULE_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: ({ main }) => new Map(writtenIn(main).map((name) => [name, { id: name }])),
  missing: (id, { main }: HandlerDocuments) => {
    if (id === SIEGE) return { code: 'outOfScope', message: NOT_WRITTEN };
    if (id === MODE && !main)
      return { code: 'mainScopeOnly', message: 'Only the main map has a mode; write it with scope "main".' };
    return { code: 'unknownId', message: `got "${id}". The modules are ${writtenIn(main).join(', ')}.` };
  },
  etag: (documents, id) => settingEtag(moduleValue(documents, moduleName(id))),
  current: (documents, id) => JSON.stringify(moduleValue(documents, moduleName(id)) ?? null),
  summary: (id, _touches, draft) => {
    const value = moduleValue(draft, moduleName(id));
    const state = value === undefined ? 'off' : `on ${JSON.stringify(value)}`;
    return `module ${id}: ${state} | etag ${settingEtag(value)}`;
  },
  ops: { replace, patch, delete: remove },
};
