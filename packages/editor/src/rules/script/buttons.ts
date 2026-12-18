import {
  Amount,
  type ButtonIcon,
  type Language,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
  MISSION_BUTTONS,
} from '@open-northland/data';
import type { Button, ButtonId, ScriptDocument, TextId, TextsDocument } from '@open-northland/map-format';
import type { RecordChange } from '../../history/index.js';
import { freeId, type IdRefusal, type ScopeDocuments } from '../../model/index.js';
import { writtenText } from '../../texts/records.js';
import { textUses } from '../../texts/uses.js';
import { deleteFromScript } from './delete.js';
import { type RuleStep, ruleStep, type ScriptEdit, type TextScriptEdit } from './edit.js';
import { rewritten, ruleEdit } from './rules.js';
import { appended, type NewThing, named } from './things.js';

const PREFIX = 'bt';
/** The picture a new button carries until its author picks another. Editor design value. */
export const NEW_BUTTON_ICON: ButtonIcon = 'star';
const NONE: readonly never[] = [];

/** The buttons `script` lists. */
export const listedButtons = (script: ScriptDocument): readonly Button[] => script.buttons ?? NONE;

/** A good an answered press of a button takes from the seat, and how many of it. */
export type CostGood = NonNullable<Button['cost']>[number];

/** A new button and the texts it wrote, or why there is none. */
export type NewButton = NewThing<ButtonId> & Pick<TextScriptEdit, 'baseStrings' | 'records'>;

/** `row` with its fields in the order the format lists them, so an edit writes what a fresh one would. */
function inOrder(row: Button): Button {
  const { id, label, text, hint, icon, pinned, once, cooldownSeconds, shownAtStart, cost } = row;
  return {
    id,
    ...(label === undefined ? {} : { label }),
    text,
    ...(hint === undefined ? {} : { hint }),
    icon,
    ...(pinned === true ? { pinned } : {}),
    ...(once === true ? { once } : {}),
    ...(cooldownSeconds === undefined ? {} : { cooldownSeconds }),
    ...(shownAtStart === true ? { shownAtStart } : {}),
    ...(cost === undefined || cost.length === 0 ? {} : { cost }),
  };
}

/**
 * The script with a new button under the next free id, its caption `caption` in `language` written as a
 * new text of `texts`, carrying `icon` and named `label`. Refused, every document as it was, once the
 * button or text ids ran out or the script holds as many buttons as the format takes. Throws for a
 * blank caption, which the format refuses.
 */
export function addButton(
  script: ScriptDocument,
  texts: TextsDocument,
  language: Language,
  caption: string,
  options: {
    readonly label?: string | undefined;
    readonly icon?: ButtonIcon;
    /** Every seat holds it shown with no rule; left out where a line shows it. */
    readonly shownAtStart?: boolean;
  } = {},
): NewButton {
  const written = writtenText(texts, undefined, language, caption);
  const unwritten = { baseStrings: texts, records: new Map<TextId, RecordChange>() };
  if (written.refused !== null)
    return {
      ...ruleEdit(script, script, ruleStep('newButton')),
      ...unwritten,
      id: null,
      refused: written.refused,
    };
  const text = written.id;
  if (text === undefined) throw new RangeError('rules: a button reads a caption');
  const made = putButton(
    script,
    named(
      {
        text,
        icon: options.icon ?? NEW_BUTTON_ICON,
        ...(options.shownAtStart === true ? { shownAtStart: true } : {}),
      },
      options.label,
    ),
  );
  return { ...made, ...(made.id === null ? unwritten : { baseStrings: texts, records: written.records }) };
}

/** The script with a new button holding `fields` under the next free id; refused once the ids ran out
 *  or the script holds as many buttons as the format takes. Throws for a cost {@link checkCost}
 *  refuses. */
export function putButton(script: ScriptDocument, fields: Omit<Button, 'id'>): NewThing<ButtonId> {
  checkCost(fields.cost ?? []);
  const buttons = script.buttons ?? [];
  const id = freeId(
    PREFIX,
    buttons.map((row) => row.id),
  ) as ButtonId | null;
  const row = (free: ButtonId): Button => inOrder({ id: free, ...fields });
  const put = (rows: Button[]): ScriptDocument => ({ ...script, buttons: rows });
  return appended(script, buttons, MISSION_BUTTONS, id, row, put, 'newButton');
}

/** A setting of a button, each its own undo step: the text of its caption, the text its hover shows
 *  (null for none), its picture, its place on the shortcut row, whether a press takes it away, its
 *  wait between presses (null for none), and the goods a press costs (null or none for a free one). */
export type ButtonSetting =
  | { readonly setting: 'text'; readonly value: TextId }
  | { readonly setting: 'hint'; readonly value: TextId | null }
  | { readonly setting: 'icon'; readonly value: ButtonIcon }
  | { readonly setting: 'pinned' | 'once' | 'shownAtStart'; readonly value: boolean }
  | { readonly setting: 'cooldownSeconds'; readonly value: number | null }
  | { readonly setting: 'cost'; readonly value: readonly CostGood[] | null };

const SETTING_STEPS = {
  text: 'buttonText',
  hint: 'buttonHint',
  icon: 'buttonIcon',
  pinned: 'buttonPinned',
  once: 'buttonOnce',
  cooldownSeconds: 'buttonCooldown',
  shownAtStart: 'buttonShownAtStart',
  cost: 'buttonCost',
} as const satisfies Record<ButtonSetting['setting'], RuleStep>;

/** The cost `value` sets: none for a free button. */
const costOf = (value: readonly CostGood[] | null): readonly CostGood[] => value ?? [];

/** `row` with `change` applied. */
function changedRow(row: Button, change: ButtonSetting): Button {
  switch (change.setting) {
    case 'text':
      return { ...row, text: change.value };
    case 'hint': {
      const { hint: _, ...plain } = row;
      return change.value === null ? plain : { ...plain, hint: change.value };
    }
    case 'icon':
      return { ...row, icon: change.value };
    case 'pinned':
    case 'once':
    case 'shownAtStart': {
      const { [change.setting]: _, ...plain } = row;
      return change.value ? { ...plain, [change.setting]: true } : plain;
    }
    case 'cooldownSeconds': {
      const { cooldownSeconds: _, ...plain } = row;
      return change.value === null ? plain : { ...plain, cooldownSeconds: change.value };
    }
    case 'cost': {
      const { cost: _, ...plain } = row;
      const goods = costOf(change.value);
      return goods.length === 0
        ? plain
        : { ...plain, cost: goods.map(({ good, amount }) => ({ good, amount })) };
    }
  }
}

/** Whether `row` holds what `change` sets. */
function holds(row: Button, change: ButtonSetting): boolean {
  switch (change.setting) {
    case 'text':
      return row.text === change.value;
    case 'hint':
      return (row.hint ?? null) === change.value;
    case 'icon':
      return row.icon === change.value;
    case 'pinned':
    case 'once':
    case 'shownAtStart':
      return (row[change.setting] === true) === change.value;
    case 'cooldownSeconds':
      return (row.cooldownSeconds ?? null) === change.value;
    case 'cost': {
      const held = row.cost ?? [];
      const goods = costOf(change.value);
      return (
        held.length === goods.length &&
        held.every((each, at) => each.good === goods[at]?.good && each.amount === goods[at]?.amount)
      );
    }
  }
}

/** `script` with button `id` as `change` leaves it; the same script for a change it holds already. */
function withButton(
  script: ScriptDocument,
  id: ButtonId,
  change: (row: Button) => Button,
  step: RuleStep,
): ScriptEdit {
  const rows = script.buttons ?? [];
  if (!rows.some((row) => row.id === id)) throw new Error(`rules: the script has no button ${id}`);
  const next = rewritten(rows, (row) => {
    const changed = row.id === id ? change(row) : row;
    return changed === row ? row : inOrder(changed);
  });
  return ruleEdit(script, next === rows ? script : { ...script, buttons: next }, ruleStep(step));
}

/** Refuses a cost the format cannot hold: more goods than a button asks, a good twice, or an amount
 *  the format's `Amount` refuses. */
function checkCost(cost: readonly CostGood[]): void {
  if (cost.length > MISSION_BUTTON_MAX_COST_GOODS)
    throw new RangeError(`rules: a button costs at most ${MISSION_BUTTON_MAX_COST_GOODS} goods`);
  if (new Set(cost.map((each) => each.good)).size < cost.length)
    throw new RangeError('rules: a button costs each good once');
  if (cost.some((each) => !Amount.safeParse(each.amount).success))
    throw new RangeError('rules: a button costs whole amounts above zero');
}

/**
 * The script with setting `change` of button `id`; no step where the button holds it already. Throws for
 * a cooldown outside the format's 1 to {@link MISSION_BUTTON_MAX_COOLDOWN_SECONDS} whole seconds, and for
 * a cost {@link checkCost} refuses.
 */
export function setButton(script: ScriptDocument, id: ButtonId, change: ButtonSetting): ScriptEdit {
  const seconds = change.setting === 'cooldownSeconds' ? change.value : null;
  if (
    seconds !== null &&
    (!Number.isInteger(seconds) || seconds < 1 || seconds > MISSION_BUTTON_MAX_COOLDOWN_SECONDS)
  )
    throw new RangeError(`rules: a button waits 1 to ${MISSION_BUTTON_MAX_COOLDOWN_SECONDS} seconds`);
  if (change.setting === 'cost') checkCost(costOf(change.value));
  const apply = (row: Button): Button => (holds(row, change) ? row : changedRow(row, change));
  return withButton(script, id, apply, SETTING_STEPS[change.setting]);
}

/** The text a button's form writes: its caption or the longer text its hover shows. */
export type ButtonText = 'text' | 'hint';

/** A button's text written, and why it was not. */
export type ButtonTextEdit = TextScriptEdit & { readonly refused: IdRefusal | null };

/**
 * Button `id` of `scope` reading `typed` in `language` as its caption or its hover text. A text the
 * button names is written over in that language; a hover text it lacks is a new text. An emptied
 * caption keeps the words it held, as a button always has one; an emptied hover text goes, and its
 * record with it where nothing else names it. Refused, the documents as they were, once the text ids
 * ran out.
 */
export function writeButtonText(
  { script, texts, briefing }: ScopeDocuments,
  id: ButtonId,
  field: ButtonText,
  language: Language,
  typed: string,
): ButtonTextEdit {
  const step = field === 'text' ? 'buttonText' : 'buttonHint';
  const row = script.buttons?.find((each) => each.id === id);
  if (row === undefined) throw new Error(`rules: the script has no button ${id}`);
  const unchanged = (refused: IdRefusal | null): ButtonTextEdit => ({
    ...ruleEdit(script, script, ruleStep(step)),
    baseStrings: texts,
    records: new Map(),
    refused,
  });
  const held = row[field];
  const written = writtenText(texts, held, language, typed);
  if (written.refused !== null) return unchanged(written.refused);
  if (written.id === undefined && field === 'text') return unchanged(null);
  const named = written.id;
  const change: ButtonSetting =
    field === 'text' && named !== undefined
      ? { setting: 'text', value: named }
      : { setting: 'hint', value: named ?? null };
  const edit = setButton(script, id, change);
  const records = new Map(written.records);
  const gone = held !== undefined && named === undefined;
  if (gone && !textUses({ script: edit.script, texts, briefing }).has(held)) {
    const words = texts.texts[held];
    if (words !== undefined) records.set(held, { before: words, after: undefined });
  }
  return { ...edit, baseStrings: texts, records, refused: null };
}

/** The script of `scope` without button `id`, every field that names it emptied (`deleteFromScript`),
 *  and its caption and hover text where nothing else names them. */
export function deleteButton(scope: ScopeDocuments, id: ButtonId): TextScriptEdit {
  const row = scope.script.buttons?.find((each) => each.id === id);
  const edit = deleteFromScript(scope.script, id);
  const uses = textUses({ ...scope, script: edit.script });
  const records = new Map<TextId, RecordChange>();
  for (const text of [row?.text, row?.hint]) {
    const words = text === undefined ? undefined : scope.texts.texts[text];
    if (text !== undefined && words !== undefined && !uses.has(text))
      records.set(text, { before: words, after: undefined });
  }
  return { ...edit, baseStrings: scope.texts, records };
}
