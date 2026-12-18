import {
  Amount,
  BUTTON_ICONS,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
} from '@open-northland/data';
import { type ButtonSetting, NEW_BUTTON_ICON, putButton, setButton } from '@open-northland/editor/rules';
import type { Button, ButtonId } from '@open-northland/map-format';
import { z } from 'zod';
import { buttonText } from '../reads/thing-rows.js';
import type { Batch } from './batch.js';
import type { OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  recordThing,
  roomProblem,
  TEXT_ID,
  textOf,
  thingHandler,
  valuePath,
} from './things.js';
import { contentIn } from './units/value.js';

const TYPE = 'button';
const TEXT = 'text';
const HINT = 'hint';
const ICON = 'icon';
const PINNED = 'pinned';
const ONCE = 'once';
const COOLDOWN = 'cooldownSeconds';
const SHOWN_AT_START = 'shownAtStart';
const COST = 'cost';
const GOOD = 'good';
const KEYS = [LABEL, TEXT, HINT, ICON, PINNED, ONCE, COOLDOWN, SHOWN_AT_START, COST];
const SETTING_TEXTS: Readonly<Record<string, string>> = {
  [ICON]: `one of ${BUTTON_ICONS.join(', ')}`,
  [PINNED]: "true: it also stands on the main screen's shortcut row",
  [ONCE]: 'true: a press a rule answers takes it away from the seat that pressed until a rule shows it again',
  [SHOWN_AT_START]: 'true: every seat holds it shown from the start, with no rule showing it',
  [COOLDOWN]: `whole seconds 1..${MISSION_BUTTON_MAX_COOLDOWN_SECONDS} the seat waits after a press a rule answered before its next press; null for none on a patch`,
  [COST]: `1..${MISSION_BUTTON_MAX_COST_GOODS} of {"good": a good of the data pack, "amount": a whole number above 0}, each good once: what a press a rule answered takes from the seat's houses; null for a free button on a patch`,
};
/** A cost as it is written: each good by name with its amount. */
const CostRows = z
  .array(z.strictObject({ good: z.string(), amount: Amount }))
  .min(1)
  .max(MISSION_BUTTON_MAX_COST_GOODS);

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** The cost `value` writes, each good one of the pack named once; null takes it off on a patch. */
function costOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  patching: boolean,
  batch: Batch,
): { readonly setting: ButtonSetting | null; readonly problems: readonly Problem[] } {
  const written = value[COST];
  if (written === undefined) return { setting: null, problems: [] };
  if (written === null && patching) return { setting: { setting: 'cost', value: null }, problems: [] };
  const at = [...path, COST];
  const parsed = CostRows.safeParse(written);
  if (!parsed.success) {
    const message = `got ${sent(written)}. ${COST} takes ${SETTING_TEXTS[COST]}.`;
    return { setting: null, problems: [problem(at, 'invalidValue', message)] };
  }
  const { goods } = batch.ports.content.names;
  const problems = parsed.data.flatMap(({ good }, row) => {
    const named = contentIn(good, goods, 'good', [...at, row, GOOD], batch);
    return named.ok ? [] : named.problems;
  });
  if (new Set(parsed.data.map((each) => each.good)).size < parsed.data.length)
    problems.push(problem(at, 'invalidValue', 'names a good twice. A button costs each good once.'));
  return problems.length > 0
    ? { setting: null, problems }
    : { setting: { setting: 'cost', value: parsed.data }, problems };
}

/** The settings `value` gives beside its label and texts, checked; a patch may clear a cooldown or a
 *  cost. */
function settingsOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  patching: boolean,
  batch: Batch,
): { readonly settings: readonly ButtonSetting[]; readonly problems: readonly Problem[] } {
  const settings: ButtonSetting[] = [];
  const problems: Problem[] = [];
  const parse = <Value>(key: string, schema: z.ZodType<Value>, write: (parsed: Value) => ButtonSetting) => {
    const written = value[key];
    if (written === undefined) return;
    const parsed = schema.safeParse(written);
    if (parsed.success) settings.push(write(parsed.data));
    else
      problems.push(
        problem([...path, key], 'invalidValue', `got ${sent(written)}. ${key} takes ${SETTING_TEXTS[key]}.`),
      );
  };
  parse(ICON, z.enum(BUTTON_ICONS), (icon) => ({ setting: 'icon', value: icon }));
  parse(PINNED, z.boolean(), (on) => ({ setting: 'pinned', value: on }));
  parse(ONCE, z.boolean(), (on) => ({ setting: 'once', value: on }));
  parse(SHOWN_AT_START, z.boolean(), (on) => ({ setting: 'shownAtStart', value: on }));
  const seconds = z.number().int().min(1).max(MISSION_BUTTON_MAX_COOLDOWN_SECONDS);
  parse(COOLDOWN, patching ? seconds.nullable() : seconds, (wait) => ({
    setting: 'cooldownSeconds',
    value: wait,
  }));
  const cost = costOf(value, path, patching, batch);
  if (cost.setting !== null) settings.push(cost.setting);
  problems.push(...cost.problems);
  return { settings, problems };
}

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = keyProblems(value, KEYS, { key: 'id', noun: TYPE }, path);
    const label = labelOf(value, path, false);
    if (!label.ok) problems.push(...label.problems);
    const text = textOf(value, TEXT, path, batch, false);
    const hint = textOf(value, HINT, path, batch, false);
    const { settings, problems: wrong } = settingsOf(value, path, false, batch);
    problems.push(...text.problems, ...hint.problems, ...wrong);
    if (value[TEXT] === undefined)
      problems.push(problem(path, 'missingField', `A ${TYPE} needs its caption: "${TEXT}": ${TEXT_ID}.`));
    const room = roomProblem(batch, TYPE, op.index);
    if (room !== null) problems.push(room);
    const caption = text.text;
    if (problems.length > 0 || !label.ok || caption === undefined || caption === null)
      return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        const fields = {
          text: caption,
          ...(hint.text === undefined || hint.text === null ? {} : { hint: hint.text }),
          icon: NEW_BUTTON_ICON,
        };
        const edit = putButton(draft.script, fields);
        if (edit.id !== id) throw new Error(`apply_edits: button ${id} came out as ${edit.id}`);
        // The new button has the id the batch allocated it.
        const button = id as ButtonId;
        draft.script = settings.reduce(
          (script, change) => setButton(script, button, change).script,
          edit.script,
        );
        recordThing(draft, edit.parts, { type: TYPE, id, change: 'created' });
      },
    };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const problems = keyProblems(op.value, KEYS, { key: 'id', noun: TYPE }, path);
    const label = labelOf(op.value, path, true);
    if (!label.ok) problems.push(...label.problems);
    const text = textOf(op.value, TEXT, path, batch, false);
    const hint = textOf(op.value, HINT, path, batch, true);
    const { settings, problems: wrong } = settingsOf(op.value, path, true, batch);
    problems.push(...text.problems, ...hint.problems, ...wrong);
    const changes: ButtonSetting[] = [
      ...(text.text === undefined || text.text === null
        ? []
        : [{ setting: 'text', value: text.text } as const]),
      ...(hint.text === undefined ? [] : [{ setting: 'hint', value: hint.text } as const]),
      ...settings,
    ];
    if (label.ok && !label.write.written && changes.length === 0 && problems.length === 0)
      problems.push(problem(path, 'missingField', `A patch of a ${TYPE} writes ${KEYS.join(', ')}.`));
    if (problems.length > 0 || !label.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        const before = draft.script;
        // A thing of the button type has a button id.
        const button = id as ButtonId;
        draft.script = changes.reduce((script, change) => setButton(script, button, change).script, before);
        // Without a change of its own the label step writes the label and reports it changed.
        const change = draft.script === before ? 'unchanged' : 'patched';
        recordThing(draft, draft.script === before ? [] : ['rules'], { type: TYPE, id, change });
      },
    };
  },
};

/** What a button holds beside its id, as a create or a patch writes it. */
const held = ({ id: _, ...button }: Button) => button;

/** Buttons: made past the largest id with a caption text, their texts, picture and settings patched,
 *  deleted. */
export const BUTTON_HANDLER = thingHandler({
  type: TYPE,
  target: TYPE,
  ids: { prefix: 'bt' },
  // A row of the button type is a button.
  view: (row) => held(row as Button),
  describe: (row) => buttonText(row as Button),
  create,
  patch,
});
