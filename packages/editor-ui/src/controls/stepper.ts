import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setTip } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import type { EditorMessages } from '../i18n/index.js';
import { KEY_ATTRIBUTE } from './control-key.js';
import { createNote } from './note.js';
import './controls.css';

/** A count's bounds, the least 0 unless `min` says otherwise, and the step its buttons move it by. */
export interface StepperRange {
  readonly min?: number;
  readonly max: number;
  readonly step: number;
}

/** What a stepper names and does: its row's key and name, and the count it asks for. */
export interface StepperSpec {
  readonly key: string;
  readonly name: string;
  readonly range: StepperRange;
  readonly value: number;
  readonly enabled: boolean;
  /** What the last edit here said, kept until the next one; empty for nothing. */
  readonly said: string;
  /** Ask for `count`, `note` said beside the field once it is taken; the words of why the map refused
   *  it, or null. */
  readonly set: (count: number, note: string) => string | null;
}

/**
 * A count's stepper: minus, the number as a field, plus. A button steps by the
 * range's step; a typed number commits on Enter or when the focus leaves, one past a bound takes the
 * bound and says so beside the field, and Esc puts back the count the map holds. What the map refuses
 * is said there too, until the next count it takes.
 */
export function createStepper(words: EditorMessages['players']['start'], spec: StepperSpec): HTMLElement {
  const root = element('span', 'editor-stepper');
  const note = createNote();
  const { range, value } = spec;
  const min = range.min ?? 0;
  const less = button('editor-square-button editor-stepper__button', GLYPH.minus);
  const more = button('editor-square-button editor-stepper__button', GLYPH.plus);
  const field = quietTextField(element('input', 'editor-textfield editor-stepper__field'));
  field.type = 'text';
  field.inputMode = 'numeric';
  field.value = String(value);
  field.defaultValue = String(value);
  field.setAttribute('aria-label', spec.name);
  less.setAttribute(KEY_ATTRIBUTE, `${spec.key}.less`);
  more.setAttribute(KEY_ATTRIBUTE, `${spec.key}.more`);
  field.setAttribute(KEY_ATTRIBUTE, `${spec.key}.count`);
  const lessLabel = formatMessage(words.less, { name: spec.name });
  const moreLabel = formatMessage(words.more, { name: spec.name });
  less.setAttribute('aria-label', lessLabel);
  more.setAttribute('aria-label', moreLabel);
  setTip(less, lessLabel);
  setTip(more, moreLabel);
  less.disabled = !spec.enabled || value <= min;
  more.disabled = !spec.enabled || value >= range.max;
  field.disabled = !spec.enabled;
  if (spec.said !== '') note.say(spec.said);
  const ask = (count: number, said: string): void => {
    const refused = spec.set(count, said);
    // A count the map held already draws nothing anew, so the note is said here too.
    if (refused !== null || said !== '') note.say(refused ?? said);
  };
  less.addEventListener('click', () => ask(Math.max(min, value - range.step), ''));
  more.addEventListener('click', () => ask(Math.min(range.max, value + range.step), ''));
  field.addEventListener('change', () => {
    const typed = field.value.trim();
    const count = /^\d+$/.test(typed) ? Number(typed) : Number.NaN;
    if (Number.isNaN(count)) {
      field.value = field.defaultValue;
      note.say(words.notCount);
      return;
    }
    const bounded = Math.max(min, Math.min(range.max, count));
    // A bound the map held already draws no new field, which would go on showing what was typed.
    field.value = String(bounded);
    const bound = count > range.max ? words.atMost : count < min ? words.atLeast : '';
    ask(bounded, bound === '' ? '' : formatMessage(bound, { max: range.max, min }));
  });
  field.addEventListener('keydown', (event) => {
    // The up and down arrows step the count, as the minus and plus do, and never move the map.
    const step = event.key === 'ArrowUp' ? range.step : event.key === 'ArrowDown' ? -range.step : 0;
    if (step !== 0 && spec.enabled) {
      event.preventDefault();
      event.stopPropagation();
      ask(Math.min(range.max, Math.max(min, value + step)), '');
      return;
    }
    if (event.key !== 'Escape' || field.value === field.defaultValue) return;
    event.stopPropagation();
    field.value = field.defaultValue;
    field.select();
  });
  root.append(less, field, more);
  const holder = element('span', 'editor-stepper__holder');
  holder.append(root, note.element);
  note.clearsOnLeaving(holder);
  return holder;
}
