import { localizedMapText } from '@open-northland/content/map/strings';
import {
  type ButtonIcon,
  INT32_MAX,
  type Language,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
} from '@open-northland/data';
import {
  BUTTON_ROLES,
  type ButtonSetting,
  type ButtonText,
  buttonLines,
  type LabelRefusal,
  rulesNaming,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type Button,
  type ButtonId,
  idNumber,
  MAX_TEXT_CHARS,
  type RuleId,
  type TextsDocument,
} from '@open-northland/map-format';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { createNote, type Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { ContentChoice } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import { type Control, HOME_ATTRIBUTE, numberControl, switchControl, textControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { type AmountRow, amountRows } from '../recipes/fields/amounts.js';
import { createThingHead } from '../things/head.js';
import { explanationOf } from '../things/section.js';
import { createUsesView, lackLine } from '../things/uses.js';
import { createIconPicker } from './button-icon.js';

/** No wait between two presses, as the wait's field shows and takes it. */
const NO_WAIT = 0;
const COOLDOWN_BOUNDS = { min: NO_WAIT, max: MISSION_BUTTON_MAX_COOLDOWN_SECONDS } as const;
/** The amounts a button's cost takes of a good, as the format's `Amount` bounds them. */
export const COST_BOUNDS = { min: 1, max: INT32_MAX } as const;
/** The amount a good added to a button's cost starts at. Editor design value. */
export const FIRST_COST = 10;

export interface ButtonFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** The map's language, which the caption and the hover text are written in. */
  readonly language: () => Language;
  readonly languageTag: () => string;
  readonly texts: () => TextsDocument;
  readonly rename: (id: ButtonId, typed: string) => LabelRefusal | null;
  readonly delete: (id: ButtonId) => void;
  /** Write `typed` as button `id`'s caption or hover text. */
  readonly writeText: (id: ButtonId, field: ButtonText, typed: string) => void;
  readonly set: (id: ButtonId, change: ButtonSetting) => void;
  /** The goods a cost may take, those a tribute may ask for, as a press pays as a tribute is paid. */
  readonly goods: () => readonly ContentChoice[];
  readonly open: (line: ThingLine) => void;
  readonly showAll: (button: Button) => void;
  /** Add a rule that shows `button`, and one that waits for its press. */
  readonly addShowing: (button: Button) => void;
  readonly addPressed: (button: Button) => void;
}

export interface ButtonForm {
  readonly element: HTMLElement;
  show(button: Button): void;
  focusName(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
}

/** A label over a control and its explanation, the note under them. */
function setting(
  words: EditorMessages['rules'],
  label: string,
  control: HTMLElement,
  note: Note | null,
  ...explained: string[]
): HTMLElement {
  const section = element('section', 'editor-thing__setting');
  const line = element('div', 'editor-form__line');
  const name = element('span', '');
  write(name, label);
  const means = explanationOf(words, label, ...explained);
  line.append(name, control, means.button);
  section.append(line, means.text, ...(note === null ? [] : [note.element]));
  note?.clearsOnLeaving(section);
  return section;
}

/**
 * A button's form: its name and number, what a button is, its caption and hover text in the map's
 * language, its picture, whether it stands on the shortcut row, whether a press takes it away, the
 * wait between presses, the goods a press costs, and the lines of the rules that show, lock, hide and
 * wait for it, each a link.
 */
export function createButtonForm(deps: ButtonFormDeps): ButtonForm {
  const { words, reading, index } = deps;
  const own = words.buttons;
  const root = element('article', 'editor-thing');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let shown: Button | null = null;
  const head = createThingHead({
    deleteLabel: words.things.delete,
    explain: words.things.explainThing,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.delete(shown.id);
    },
    home: () => root,
  });
  const set = (change: ButtonSetting): void => {
    if (shown !== null) deps.set(shown.id, change);
  };

  const labels = {
    text: formatMessage(own.caption, { language: deps.languageTag() }),
    hint: formatMessage(own.hint, { language: deps.languageTag() }),
  };
  /** A text field of the button in the map's language, the words it holds in another language as
   *  its placeholder. */
  const textOf = (field: ButtonText, note: Note, none: string): Control<Button> =>
    textControl<Button>({
      key: `button.${field}`,
      label: labels[field],
      read(button) {
        const id = button[field];
        const record = id === undefined ? undefined : deps.texts().texts[id];
        const written = record?.[deps.language()] ?? '';
        const fallback = written === '' ? localizedMapText(record, deps.language()) : undefined;
        return { text: written, fallback: fallback ?? none };
      },
      open: () => true,
      waits: '',
      note,
      emptied: field === 'text' ? own.captionKept : null,
      longest: MAX_TEXT_CHARS,
      write(typed) {
        if (shown !== null) deps.writeText(shown.id, field, typed);
      },
    });
  const captionNote = createNote(true);
  const caption = textOf('text', captionNote, '');
  const hintNote = createNote(true);
  const hint = textOf('hint', hintNote, own.hintNone);
  const icons = createIconPicker({
    key: 'button.icon',
    label: own.icon,
    names: own.icons,
    pick: (icon: ButtonIcon) => set({ setting: 'icon', value: icon }),
  });
  const pinned = switchControl<Button>({
    key: 'button.pinned',
    label: own.pinned,
    read: (button) => button.pinned === true,
    write: (on) => set({ setting: 'pinned', value: on }),
  });
  const once = switchControl<Button>({
    key: 'button.once',
    label: own.once,
    read: (button) => button.once === true,
    write: (on) => set({ setting: 'once', value: on }),
  });
  const shownAtStart = switchControl<Button>({
    key: 'button.shownAtStart',
    label: own.shownAtStart,
    read: (button) => button.shownAtStart === true,
    write: (on) => set({ setting: 'shownAtStart', value: on }),
  });
  const cooldownNote = createNote();
  const cooldown = numberControl<Button>({
    key: 'button.cooldown',
    label: own.cooldown,
    read: (button) => button.cooldownSeconds ?? NO_WAIT,
    bounds: () => COOLDOWN_BOUNDS,
    tip: words.form.timeTip,
    note: cooldownNote,
    texts: typedTexts(words.form, 'time'),
    clock: true,
    write: (seconds) => set({ setting: 'cooldownSeconds', value: seconds === NO_WAIT ? null : seconds }),
  });
  // The cost's rows as the button shown holds them; a change of one is written as the whole cost.
  let costRows: AmountRow[] = [];
  const cost = amountRows(
    {
      words: { rules: words },
      changed: () =>
        set({ setting: 'cost', value: costRows.map(({ slug, amount }) => ({ good: slug, amount })) }),
    },
    {
      key: 'button.cost',
      add: own.costAdd,
      remove: own.costRemove,
      amount: own.costAmount,
      choices: deps.goods,
      rows: () => costRows,
      bounds: COST_BOUNDS,
      fresh: FIRST_COST,
      most: MISSION_BUTTON_MAX_COST_GOODS,
    },
  );
  const free = element('span', 'editor-thing__free');
  write(free, own.costFree);
  const costSection = setting(words, own.cost, free, null, own.costNote);
  costSection.append(cost.element);
  const uses = createUsesView({
    words,
    heading: own.usedBy,
    reading,
    open: deps.open,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });
  const unshown = lackLine(own.unshown, own.addShowing, () => {
    if (shown !== null) deps.addShowing(shown);
  });
  const unpressed = lackLine(own.unpressed, own.addPressed, () => {
    if (shown !== null) deps.addPressed(shown);
  });
  const iconSection = setting(words, own.icon, element('span', ''), null, own.iconNote);
  iconSection.append(icons.element);
  root.append(
    head.element,
    setting(words, labels.text, caption.element, captionNote, own.captionNote),
    setting(words, labels.hint, hint.element, hintNote, own.hintNote),
    iconSection,
    setting(words, own.shownAtStart, shownAtStart.element, null, own.shownAtStartNote),
    setting(words, own.pinned, pinned.element, null, own.pinnedNote),
    setting(words, own.once, once.element, null, own.onceNote),
    setting(words, own.cooldown, cooldown.element, cooldownNote, own.cooldownNote),
    costSection,
    uses.element,
    unshown.element,
    unpressed.element,
  );

  return {
    element: root,
    show(button) {
      shown = button;
      const slot = idNumber(button.id);
      head.show({
        field: own.name,
        label: button.label,
        unnamed: reading.names.button(button.id)?.label ?? words.slots.buttonUnnamed,
        number: formatMessage(words.slots.slot, { slot }),
        about: [own.lead, formatMessage(own.about, { slot })],
      });
      caption.show(button, true);
      hint.show(button, true);
      icons.show(button.icon, true);
      shownAtStart.show(button, true);
      pinned.show(button, true);
      once.show(button, true);
      cooldown.show(button, true);
      costRows = (button.cost ?? []).map(({ good, amount }) => ({ slug: good, amount }));
      setHidden(free, costRows.length > 0);
      cost.show();
      const lines = buttonLines(index, button.id);
      uses.show(
        BUTTON_ROLES.map((role) => ({ title: own.roles[role], lines: lines.get(role) ?? [] })),
        rulesNaming(index, button.id),
        // A button no rule names has none that shows it, which the line under says.
        null,
      );
      unshown.show(button.shownAtStart !== true && (lines.get('shows')?.length ?? 0) === 0);
      unpressed.show((lines.get('pressed')?.length ?? 0) === 0);
    },
    focusName: () => head.focusName(),
    focusRule: (rule) => uses.focusRule(rule),
  };
}
