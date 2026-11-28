import { INT32_MAX, type RuleId, type ScriptDocument } from '@open-northland/data/map-format';
import {
  type ShiftedTime,
  type ShiftedTimes,
  type ShiftPlan,
  shiftTimes,
} from '@open-northland/editor/rules';
import { element, setAttribute, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { createNote } from '../../shell/note.js';
import { cappedList } from './listing.js';
import { readTyped, shownValue, type TypedBounds } from './slots/inputs.js';

/** Design px of the dialog, an editor design value. */
const DIALOG_WIDTH = 460;
/** The amount the dialog proposes, in seconds of the match: one minute, an editor design value. */
const PROPOSED_SECONDS = 60;
/** The time conditions the dialog lists before it counts the rest, an editor design value. */
const LISTED_TIMES = 8;
/** The amount a shift takes: a whole match time from a second up to the longest time a line holds. */
const AMOUNT: TypedBounds = { min: 1, max: INT32_MAX, clock: true };
const WAYS = ['later', 'earlier'] as const;
type Way = (typeof WAYS)[number];

/** A shift as the author applied it: how many conditions moved, how far and which way. */
export interface AppliedShift {
  readonly moved: number;
  readonly amount: string;
  readonly way: string;
}

export interface ShiftDialogDeps {
  readonly words: EditorMessages['rules'];
  readonly shell: EditorMessages['shell'];
  readonly script: ScriptDocument;
  /** The selected rules, in run order. */
  readonly ids: readonly RuleId[];
  /** What shifting the selected rules moves, a time at least. */
  readonly plan: ShiftPlan & { readonly reach: NonNullable<ShiftPlan['reach']> };
  /** A rule as running text names it: „#3 „Fala””. */
  readonly title: (id: RuleId) => string;
  readonly scale: number;
  readonly closeLabel: string;
  readonly shift: (edit: ShiftedTimes, applied: AppliedShift) => void;
  readonly closed: () => void;
}

/**
 * „Przesuń czasy” over a bulk selection (UI.md "Rule list"): the time conditions the selected rules
 * hold, each with the time it moves to, the amount as a match time and whether later or earlier, then
 * one undo step. While the amount is unreadable, or would take a time before the match's start or past
 * the longest a line holds, the note under it says why, naming the time that bounds it and the most the
 * shift may be, and the primary button waits. The repeating rules whose interval moves, and those whose
 * pause stays, are named.
 */
export function openShiftDialog(deps: ShiftDialogDeps): { close(): void } {
  const bulk = deps.words.list.bulk;
  const tag = bcp47Tag();
  const { plan } = deps;
  const counted = (forms: PluralForms, count: number, values: Readonly<Record<string, string>> = {}) =>
    formatMessage(pluralForm(count, forms, tag), { count, ...values });
  const clock = (seconds: number): string => shownValue(AMOUNT, seconds);
  const ruleNames = (ids: readonly RuleId[]): string => ids.map(deps.title).join(bulk.shiftJoiner);
  let way: Way = 'later';
  let edit: ShiftedTimes | null = null;
  let seconds = PROPOSED_SECONDS;

  const dialog = openEditorDialog({
    title: bulk.shiftTimes,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: deps.closeLabel,
    closed: deps.closed,
    actions: {
      cancel: bulk.shiftCancel,
      primary: {
        label: bulk.shiftConfirm,
        run: () => {
          if (edit === null) return;
          const ways = { later: bulk.shiftLater, earlier: bulk.shiftEarlier };
          deps.shift(edit, { moved: plan.times.length, amount: clock(seconds), way: ways[way] });
        },
      },
    },
  });
  const count = element('p', 'editor-note');
  write(count, counted(bulk.shiftCount, plan.times.length));
  let list = element('ul', '');
  const row = element('div', 'editor-shift__row');
  const caption = element('span', '');
  write(caption, bulk.shiftBy);
  const amount = quietTextField(
    element('input', 'editor-textfield editor-slot-menu__input editor-shift__amount'),
  );
  amount.type = 'text';
  amount.setAttribute('aria-label', bulk.shiftBy);
  amount.value = clock(PROPOSED_SECONDS);
  const ways = createSegmented(WAYS, bulk.shiftWay, (picked) => {
    way = picked;
    settle();
  });
  row.append(caption, amount, ways.element);
  const refusal = createNote();
  const repeats = element('p', 'editor-note');
  repeats.setAttribute('aria-live', 'polite');

  /** The listed times, each moved by `by` seconds, or as they are while the shift is refused. */
  const listTimes = (by: number | null): void => {
    const line = (time: ShiftedTime): HTMLElement => {
      const item = element('li', '');
      const rule = deps.title(time.rule);
      write(
        item,
        by === null
          ? formatMessage(bulk.shiftHeld, { rule, time: clock(time.seconds) })
          : formatMessage(bulk.shiftLine, {
              rule,
              before: clock(time.seconds),
              after: clock(time.seconds + by),
            }),
      );
      return item;
    };
    const drawn = cappedList('editor-dialog__list', plan.times, line, LISTED_TIMES, (rest) =>
      formatMessage(bulk.shiftMore, { count: rest }),
    );
    list.replaceWith(drawn);
    list = drawn;
  };

  /** Why a shift by `by` seconds is refused: the time that bounds it, and the most it may be. */
  const outOfReach = (by: number): string => {
    const limit = by < 0 ? plan.reach.earlier : plan.reach.later;
    return formatMessage(by < 0 ? bulk.shiftTooEarly : bulk.shiftTooLate, {
      rule: deps.title(limit.by.rule),
      time: clock(limit.by.seconds),
      most: clock(limit.most),
    });
  };

  function settle(): void {
    ways.update({ later: { label: bulk.shiftLater }, earlier: { label: bulk.shiftEarlier } }, way);
    const read = readTyped(amount.value, AMOUNT, deps.words.slots.typed);
    let refused: string | null = null;
    let by: number | null = null;
    edit = null;
    if ('refused' in read) refused = read.refused;
    else {
      seconds = read.value;
      by = way === 'later' ? read.value : -read.value;
      const tried = shiftTimes(deps.script, deps.ids, by);
      if (tried.refused === null) edit = tried;
      else refused = outOfReach(by);
    }
    setAttribute(amount, 'aria-invalid', String(refused !== null));
    if (refused === null) setHidden(refusal.element, true);
    else refusal.say(refused);
    dialog.primary.disabled = edit === null;
    listTimes(edit === null ? null : by);
    const paced = edit?.paceChanged ?? [];
    const said = [
      ...(paced.length === 0 ? [] : [counted(bulk.shiftPace, paced.length, { rules: ruleNames(paced) })]),
      ...(plan.paused.length === 0
        ? []
        : [counted(bulk.shiftPause, plan.paused.length, { rules: ruleNames(plan.paused) })]),
    ];
    write(repeats, joinSentences(deps.shell, said));
    setHidden(repeats, said.length === 0);
  }
  amount.addEventListener('input', settle);
  dialog.body.append(count, list, row, refusal.element, repeats);
  settle();
  // The amount is what the dialog asks for, so it takes the keyboard at once.
  amount.focus();
  amount.select();
  return { close: dialog.close };
}
