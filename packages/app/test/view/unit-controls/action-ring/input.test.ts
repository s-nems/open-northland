import { describe, expect, it } from 'vitest';
import { ACTION_COMMANDS, type ActionCommand } from '../../../../src/hud/action-ring/index.js';
import { createActionRingInput } from '../../../../src/view/unit-controls/action-ring/input.js';
import type { MenuMode } from '../../../../src/view/unit-controls/action-ring/types.js';

const TARGETS = [4, 9] as const;

function command(id: ActionCommand['id']): ActionCommand {
  const found = ACTION_COMMANDS.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no command ${id}`);
  return found;
}

/** Why the harness's ring greys out the son order. */
const WITHHELD_REASON = 'Population limit';

/** The ring input over a recording mount: every seam call lands in `calls`, in order. */
function harness(mode: MenuMode, ringVisible = true, accepts = true) {
  const calls: string[] = [];
  let targets: readonly number[] = TARGETS;
  const input = createActionRingInput({
    uiString: (table, id) => `fixture:${table}:${id}`,
    showTip: (text, x, y) => calls.push(`tip ${text} ${x},${y}`),
    hideTip: () => calls.push('hideTip'),
    toCanvas: (x, y) => ({ x, y }),
    getMode: () => mode,
    isRingVisible: () => ringVisible,
    getLayout: () => ({ buttons: [], bounds: { x: 0, y: 0, w: 0, h: 0 } }),
    getTargets: () => targets,
    withheldReason: (id) => (id === 'haveBoy' ? WITHHELD_REASON : undefined),
    onCommand: (id, to, queued) => {
      calls.push(`command ${id} ${to.join(',')}${queued ? ' queued' : ''}`);
      return accepts;
    },
    cue: (cue) => calls.push(`cue ${cue}`),
    orderCue: (cue) => calls.push(`order cue ${cue}`),
    openJobWindow: () => calls.push('openJobWindow'),
    closeMenu: () => {
      calls.push('closeMenu');
      // Closing ends the session the targets belong to.
      targets = [];
    },
  });
  const event = {
    stopped: false,
    shiftKey: false,
    preventDefault(): void {},
    stopPropagation(): void {
      this.stopped = true;
    },
  };
  return { input, calls, event };
}

describe('action ring button presses', () => {
  it("sends the order to the session's targets, read before the ring closes, and keeps the press", () => {
    const { input, calls, event } = harness('menu');

    input.press(command('sleep'), event);

    expect(calls).toEqual(['closeMenu', `command sleep ${TARGETS.join(',')}`, 'order cue confirm']);
    expect(event.stopped).toBe(true);
  });

  it('passes a Shift press on as a queued order', () => {
    const { input, calls, event } = harness('menu');
    input.press(command('eat'), { ...event, shiftKey: true });
    expect(calls).toContain(`command eat ${TARGETS.join(',')} queued`);
  });

  it('sends nothing for a greyed-out order and keeps the ring open, with the reason in its tip', () => {
    const { input, calls, event } = harness('menu');
    input.press(command('haveBoy'), event);
    input.hover(command('haveBoy'), { clientX: 30, clientY: 40 });
    expect(calls).toEqual(['cue fail', `tip fixture:misclogic:15 - ${WITHHELD_REASON} 30,40`]);
    expect(event.stopped).toBe(true);
  });
});
