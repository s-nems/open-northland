import { element, setTip, setValue, write } from '../../../../hud/dom/parts/dom.js';

export interface SliderRange {
  readonly least: number;
  readonly most: number;
  readonly step: number;
}

export interface Slider {
  readonly element: HTMLLabelElement;
  show(value: number): void;
}

/** A named value on a slider with its number beside it; `onInput` takes each value the author drags
 *  or steps to, and `onCommit` the value the author lets go of or steps to. */
export function createSlider(
  label: string,
  tip: string,
  range: SliderRange,
  onInput: (value: number) => void,
  onCommit?: (value: number) => void,
): Slider {
  const root = element('label', 'editor-slider');
  const caption = element('span', '');
  write(caption, label);
  const input = element('input', '');
  input.type = 'range';
  input.min = String(range.least);
  input.max = String(range.most);
  input.step = String(range.step);
  const output = element('output', '');
  setTip(root, tip);
  root.append(caption, input, output);
  input.addEventListener('input', () => onInput(Number(input.value)));
  if (onCommit !== undefined) input.addEventListener('change', () => onCommit(Number(input.value)));
  return {
    element: root,
    show(value) {
      setValue(input, String(value));
      write(output, String(value));
    },
  };
}
