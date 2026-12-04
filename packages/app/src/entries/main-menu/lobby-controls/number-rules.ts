import { node } from '../dom.js';

interface Range {
  readonly least: number;
  readonly most: number;
}

/**
 * A percent rule's slider in the game settings' slider look: it steps by `step` and names its value
 * beside the track. A pick lands when the thumb is let go or a key moved it.
 */
export function percentSlider(
  label: string,
  range: Range & { readonly step: number },
  format: (percent: number) => string,
  pick: (percent: number) => void,
) {
  const root = node('div', 'main-menu__settings-slider main-menu__rule-slider');
  const input = node('input', 'main-menu__settings-range');
  input.type = 'range';
  input.min = String(range.least);
  input.max = String(range.most);
  input.step = String(range.step);
  input.setAttribute('aria-label', label);
  const value = node('span', 'main-menu__settings-value');
  const paint = (): void => {
    const percent = Number(input.value);
    value.textContent = format(percent);
    input.setAttribute('aria-valuetext', format(percent));
    input.style.setProperty('--fill', String(((percent - range.least) / (range.most - range.least)) * 100));
  };
  input.addEventListener('input', paint);
  input.addEventListener('change', () => pick(Number(input.value)));
  root.append(input, value);
  return {
    root,
    update(percent: number, disabled: boolean): void {
      input.value = String(percent);
      input.disabled = disabled;
      paint();
    },
  };
}

/**
 * An off-or-number rule: a switch, and while it is on a whole number field. Switching on picks
 * `firstOn`; a number the field cannot take puts the held one back.
 */
export function limitField(
  label: string,
  range: Range,
  firstOn: number,
  pick: (limit: number | null) => void,
) {
  const root = node('div', 'main-menu__rule-limit');
  const pill = node('button', 'main-menu__toggle');
  pill.type = 'button';
  pill.setAttribute('role', 'switch');
  pill.setAttribute('aria-label', label);
  const field = node('input', 'main-menu__rule-number');
  field.type = 'number';
  field.inputMode = 'numeric';
  field.min = String(range.least);
  field.max = String(range.most);
  field.step = '1';
  field.setAttribute('aria-label', label);
  let held: number | null = null;
  pill.addEventListener('click', () => pick(held === null ? firstOn : null));
  field.addEventListener('change', () => {
    const limit = Number(field.value);
    if (Number.isInteger(limit) && limit >= range.least && limit <= range.most) pick(limit);
    else field.value = held === null ? '' : String(held);
  });
  root.append(pill, field);
  return {
    root,
    update(limit: number | null, disabled: boolean): void {
      held = limit;
      pill.disabled = disabled;
      pill.classList.toggle('is-on', limit !== null);
      pill.setAttribute('aria-checked', String(limit !== null));
      field.hidden = limit === null;
      field.disabled = disabled;
      // Typing keeps its own text until it is committed.
      if (document.activeElement !== field) field.value = limit === null ? '' : String(limit);
    },
  };
}
