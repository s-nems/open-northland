import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';

type CounterOp = Extract<MissionResultOp, { opcode: 'SetCounter' | 'AddToCounter' }>;

/**
 * Our lines: set a script counter to a value, or add an amount of either sign to it. A sum past the
 * 32-bit range stops at its end. A counter the script lacks is the map's data being wrong.
 */
export function writeScriptCounter(pass: MissionPass, mission: number, op: CounterOp): void {
  const held = pass.counters[op.counter];
  if (held === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  pass.counters[op.counter] =
    op.opcode === 'SetCounter' ? op.value : Math.min(INT32_MAX, Math.max(INT32_MIN, held + op.amount));
}
