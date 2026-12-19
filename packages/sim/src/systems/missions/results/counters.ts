import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';

type CounterOp = Extract<MissionResultOp, { opcode: 'SetCounter' | 'AddToCounter' }>;
type ChangeOp = Extract<CounterOp, { opcode: 'AddToCounter' }>;

/**
 * Our lines: set a script counter to a value, or change it by an amount: add it, take it away,
 * multiply by it or divide by it, rounding down. A result past the 32-bit range stops at its end;
 * dividing by zero leaves the counter as it was. A counter the script lacks is the map's data being
 * wrong.
 */
export function writeScriptCounter(pass: MissionPass, mission: number, op: CounterOp): void {
  const held = pass.counters[op.counter];
  if (held === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  pass.counters[op.counter] = op.opcode === 'SetCounter' ? op.value : changed(held, op);
}

function changed(held: number, { amount, operation }: ChangeOp): number {
  switch (operation ?? 'add') {
    case 'add':
      return inInt32(held + amount);
    case 'subtract':
      return inInt32(held - amount);
    case 'multiply':
      // A product of 32-bit numbers is exact below 2^53, and one past that lies far outside the range.
      return inInt32(held * amount);
    case 'divide':
      // The quotient of two 32-bit numbers floors exactly; only the lowest divided by -1 leaves the range.
      return amount === 0 ? held : inInt32(Math.floor(held / amount));
  }
}

/** `value` within the 32-bit range, with no negative zero, which a save would write as zero. */
function inInt32(value: number): number {
  return value === 0 ? 0 : Math.min(INT32_MAX, Math.max(INT32_MIN, value));
}
