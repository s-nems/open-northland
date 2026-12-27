import type { SeatMode } from '@open-northland/lockstep';
import { selectControl } from './select.js';

interface ModeOptions {
  readonly fieldClassName?: string;
  readonly label: string;
  readonly choices: readonly { readonly id: SeatMode; readonly label: string; readonly disabled?: boolean }[];
  readonly change: (mode: SeatMode) => void;
}

export function seatModeControl(options: ModeOptions) {
  let current: SeatMode = 'idle';
  const change = (mode: string): void => {
    const choice = options.choices.find((choice) => choice.id === mode);
    if (choice && !choice.disabled && choice.id !== current) options.change(choice.id);
  };
  const control = selectControl(options.label, options.choices, change, options.fieldClassName);
  return {
    root: control.root,
    update(value: SeatMode, disabled: boolean): void {
      current = value;
      control.update(value, disabled);
    },
  };
}
