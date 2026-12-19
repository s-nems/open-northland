import type { SharedField } from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import { button, setTip, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { createOptionalNumberField } from '../../../controls/number-field.js';
import { inspectorLine, inspectorRow } from './parts.js';

/** A number units may hold of their own in place of a default, such as a pool of hit points. */
export interface OwnNumberSpec {
  readonly caption: string;
  readonly tip: string;
  readonly bounds: { readonly least: number; readonly most: number };
  /** The refusal of a number out of `bounds`, with `{least}` and `{most}`. */
  readonly refusal: string;
  /** The field's key; its „Domyślne” button's is the key with `.reset`. */
  readonly key: string;
  readonly held: SharedField<number | undefined>;
  /** What an empty field stands for, shown as its placeholder. */
  readonly fallback: string;
  readonly words: { readonly mixed: string; readonly reset: string; readonly resetTip: string };
  /** Whether a value typed edits the map, which waits for the field's commit, not a tool's setting. */
  readonly editsMap: boolean;
  /** Give the units `value`, or the default with undefined. */
  readonly set: (value: number | undefined) => void;
}

/** The row of `spec`: empty for the default, „różne” where the units differ, and „Domyślne” beside one
 *  that holds a value or where they differ, which gives them all the default again. */
export function ownNumberRow(spec: OwnNumberSpec): HTMLElement {
  const { bounds, held, words } = spec;
  const field = createOptionalNumberField(
    spec.caption,
    spec.tip,
    bounds,
    formatMessage(spec.refusal, bounds),
    (value) => spec.set(value ?? undefined),
  );
  field.input.setAttribute(KEY_ATTRIBUTE, spec.key);
  if (spec.editsMap) delete field.input.dataset.toolSetting;
  if (held.kind === 'mixed') field.show(null, words.mixed);
  else field.show(held.value ?? null, spec.fallback);
  const line = inspectorLine(field.input);
  // Emptying a field that shows „różne” changes nothing, so the default comes back by this button.
  if (held.kind === 'mixed' || held.value !== undefined) {
    const reset = button('on-button');
    write(reset, words.reset);
    setTip(reset, words.resetTip);
    reset.setAttribute(KEY_ATTRIBUTE, `${spec.key}.reset`);
    reset.addEventListener('click', () => spec.set(undefined));
    line.append(reset);
  }
  return inspectorRow(spec.caption, [line, field.note]);
}
