import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { GroundTable, RuleId } from '@open-northland/map-format';
import { element, setValue, write } from '../../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { KEY_ATTRIBUTE } from '../../../../controls/control-key.js';
import { createNote, type Note } from '../../../../controls/note.js';
import type { GuardedMap } from '../../../../marks/rule-marks.js';
import type { ContentChoices } from '../../../../reading/choices.js';
import type { RuleReading } from '../../../../reading/reading.js';
import type { MapPickDeps } from '../../../../rule-lines/map-picks.js';
import { type Control, field, numberControl, selectControl, switchControl } from '../../form/fields.js';
import { typedTexts } from '../../form/parts.js';

/** What every recipe form reads and writes beside its own draft. */
export interface RecipeContext {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly choices: ContentChoices;
  /** What a place pick arms the map with. */
  readonly picks: MapPickDeps;
  /** The ground of the content's patterns, which tells a place on water from one on land. */
  readonly grounds: GroundTable;
  /** The editor's frame, which a list's popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Open rule `id` in the list, as „Przejdź do tej reguły” does. */
  readonly openRule: (id: RuleId) => void;
  readonly map: GuardedMap;
  /** The map's language as a text field's tag shows it: „PL”. */
  readonly languageTag: string;
  /** Something the author set changed: the preview and the button follow. */
  readonly changed: () => void;
  readonly toast: (text: string) => void;
}

/** A control of a recipe's form over the form's own draft. */
export interface FormControl {
  readonly element: HTMLElement;
  /** Show what the draft holds, the map's things as they stand. */
  show(): void;
}

/** Nothing the add-on controls read: a recipe's controls read the form's draft in their closures. */
export type Draftless = null;
const show = (control: Control<Draftless>) => () => control.show(null, true);

/** A labelled control of the form, its note under it. */
export function formField(
  label: string,
  control: Control<Draftless>,
  note: Note = createNote(),
): FormControl {
  return { element: field(label, control.element, null, note).element, show: show(control) };
}

/** A whole number from `min` to `max`, or a time of play in seconds where `clock`. */
export function numberField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly read: () => number;
    readonly write: (value: number) => void;
    readonly min: number;
    readonly max: number;
    readonly clock?: boolean;
  },
): FormControl {
  const form = ctx.words.rules.addons.form;
  const note = createNote(true);
  const clock = options.clock === true;
  const control = numberControl<Draftless>({
    key: options.key,
    label: options.label,
    read: options.read,
    bounds: () => ({ min: options.min, max: options.max }),
    tip: clock ? form.timeTip : form.bounds,
    note,
    texts: typedTexts(form, clock ? 'time' : 'number'),
    clock,
    write: (value) => {
      options.write(value);
      ctx.changed();
    },
  });
  return formField(options.label, control, note);
}

/** One of `choices`, by slug. */
export function choiceField(
  ctx: RecipeContext,
  key: string,
  label: string,
  choices: () => readonly DropdownChoice<string>[],
  read: () => string,
  put: (id: string) => void,
): FormControl {
  const control = selectControl<Draftless>({
    key,
    label,
    read,
    choices,
    write: (id) => {
      put(id);
      ctx.changed();
    },
  });
  return formField(label, control);
}

/** A yes or no of the draft, as a switch under its label. */
export function switchField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => boolean,
  put: (on: boolean) => void,
): FormControl {
  const control = switchControl<Draftless>({
    key,
    label,
    read,
    write: (on) => {
      put(on);
      ctx.changed();
    },
  });
  return formField(label, control);
}

/** A line of text the author types, in the map's language. */
export function textField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => string,
  put: (text: string) => void,
  multiline = false,
): FormControl & { readonly input: HTMLInputElement | HTMLTextAreaElement } {
  const input = multiline
    ? element('textarea', 'editor-addon__input editor-recipe__text')
    : quietTextField(element('input', 'editor-addon__input editor-addon__text'));
  if (input instanceof HTMLInputElement) input.type = 'text';
  input.setAttribute(KEY_ATTRIBUTE, key);
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => {
    put(input.value);
    ctx.changed();
  });
  const holder = element('div', 'editor-addon__field');
  const caption = element('span', 'editor-addon__label');
  write(caption, label);
  holder.append(caption, input);
  return {
    element: holder,
    input,
    show() {
      if (input.value === read()) return;
      if (input instanceof HTMLInputElement) setValue(input, read());
      else input.value = read();
    },
  };
}

/** The content choices as a dropdown's entries. */
export const contentEntries = (list: ContentChoices['jobs']): DropdownChoice<string>[] =>
  list.map((choice) => ({ id: choice.slug, label: choice.name }));
