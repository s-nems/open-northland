import { INT32_MAX, type RuleId, type ScriptDocument } from '@open-northland/data/map-format';
import { type ShiftedTimes, shiftedTimes, shiftTimes } from '@open-northland/editor/rules';
import { element, setAttribute, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { createNote } from './addons/fields.js';
import { readTyped, shownValue, type TypedBounds } from './slots/inputs.js';

/** Design px of the dialog, an editor design value. */
const DIALOG_WIDTH = 460;
/** The amount the dialog proposes, in seconds of the match: one minute, an editor design value. */
const PROPOSED_SECONDS = 60;
/** The amount a shift takes: a whole match time from a second up to the longest time a line holds. */
const AMOUNT: TypedBounds = { min: 1, max: INT32_MAX, clock: true };
const WAYS = ['later', 'earlier'] as const;
type Way = (typeof WAYS)[number];

export interface ShiftDialogDeps {
  readonly words: EditorMessages['rules'];
  readonly script: ScriptDocument;
  /** The selected rules, in run order. */
  readonly ids: readonly RuleId[];
  /** A rule as running text names it: „#3 „Fala””. */
  readonly title: (id: RuleId) => string;
  readonly scale: number;
  readonly closeLabel: string;
  /** Apply `edit`, which moves `moved` time conditions. */
  readonly shift: (edit: ShiftedTimes, moved: number) => void;
  readonly closed: () => void;
}

/**
 * „Przesuń czasy” over a bulk selection (UI.md "Rule list"): how many time conditions the selected
 * rules hold, the amount as a match time and whether later or earlier, then one undo step. While the
 * amount is unreadable or would take a time out of the format's bounds the note under it says why and
 * the primary button waits; the rules whose interval the shift changes are named before it applies.
 * Opens nothing, null, when the rules hold no time a shift moves.
 */
export function openShiftDialog(deps: ShiftDialogDeps): { close(): void } | null {
  const bulk = deps.words.list.bulk;
  const tag = bcp47Tag();
  const times = shiftedTimes(deps.script, deps.ids);
  if (times === 0) return null;
  let way: Way = 'later';
  let edit: ShiftedTimes | null = null;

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
          if (edit !== null) deps.shift(edit, times);
        },
      },
    },
  });
  const counted = element('p', 'editor-note');
  write(counted, formatMessage(pluralForm(times, bulk.shiftCount, tag), { count: times }));
  const row = element('div', 'editor-shift__row');
  const caption = element('span', '');
  write(caption, bulk.shiftBy);
  const amount = quietTextField(element('input', 'editor-slot-menu__input editor-shift__amount'));
  amount.type = 'text';
  amount.setAttribute('aria-label', bulk.shiftBy);
  amount.value = shownValue(AMOUNT, PROPOSED_SECONDS);
  const ways = createSegmented(WAYS, bulk.shiftWay, (picked) => {
    way = picked;
    settle();
  });
  row.append(caption, amount, ways.element);
  const refusal = createNote();
  const pace = element('p', 'editor-note');
  pace.setAttribute('aria-live', 'polite');
  const pause = element('p', 'editor-note');
  write(pause, bulk.shiftPause);

  function settle(): void {
    ways.update({ later: { label: bulk.shiftLater }, earlier: { label: bulk.shiftEarlier } }, way);
    const read = readTyped(amount.value, AMOUNT, deps.words.slots.typed);
    const tried =
      'refused' in read
        ? null
        : shiftTimes(deps.script, deps.ids, way === 'later' ? read.value : -read.value);
    const refused =
      'refused' in read ? read.refused : tried?.refused === 'outOfRange' ? bulk.shiftOutOfRange : null;
    edit = refused === null ? tried : null;
    setAttribute(amount, 'aria-invalid', String(refused !== null));
    if (refused === null) setHidden(refusal.element, true);
    else refusal.say(refused);
    dialog.primary.disabled = edit === null;
    const changed = edit?.paceChanged ?? [];
    const rules = changed.map(deps.title).join(bulk.shiftJoiner);
    write(pace, changed.length === 0 ? '' : formatMessage(bulk.shiftPace, { rules }));
    setHidden(pace, changed.length === 0);
  }
  amount.addEventListener('input', settle);
  dialog.body.append(counted, row, refusal.element, pace, pause);
  settle();
  // The amount is what the dialog asks for, so it takes the keyboard at once.
  amount.focus();
  amount.select();
  return { close: dialog.close };
}
