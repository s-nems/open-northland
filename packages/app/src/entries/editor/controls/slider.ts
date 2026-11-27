import { element, setTip, setValue, write } from '../../../hud/dom/parts/dom.js';
import './controls.css';

export interface SliderRange {
  readonly least: number;
  readonly most: number;
  readonly step: number;
}

export interface Slider {
  readonly element: HTMLLabelElement;
  /** Show `value`, and beside it `text` where the value it stands for falls between the steps. */
  show(value: number, text?: string): void;
}

/** A run of key presses on a slider ends this long after its last press. An editor design value. */
const KEY_RUN_MS = 700;

/** A named value on a slider with its number beside it; `onInput` takes each value the author drags
 *  or steps to, and `onCommit` the value the author lets go of, or a run of key presses ends on: the
 *  keyboard leaving the slider or a pause after its last press. */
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
  if (onCommit !== undefined) {
    let run: number | null = null;
    const endRun = (): void => {
      if (run === null) return;
      window.clearTimeout(run);
      run = null;
      onCommit(Number(input.value));
    };
    input.addEventListener('keydown', () => {
      if (run !== null) window.clearTimeout(run);
      run = window.setTimeout(endRun, KEY_RUN_MS);
    });
    input.addEventListener('blur', endRun);
    // A change the keys made waits for the run's end; one the pointer made commits at once.
    input.addEventListener('change', () => {
      if (run === null) onCommit(Number(input.value));
    });
  }
  return {
    element: root,
    show(value, text = String(value)) {
      setValue(input, String(value));
      write(output, text);
    },
  };
}
