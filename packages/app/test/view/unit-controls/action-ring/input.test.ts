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

/** The ring input over a recording mount: every seam call lands in `calls`, in order. */
/** Why the harness's ring greys out the son order. */
const WITHHELD_REASON = 'Population limit';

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

    expect(calls).toEqual(['closeMenu', `command sleep ${TARGETS.join(',')}`, 'cue confirm']);
    expect(event.stopped).toBe(true);
  });

  it('passes a Shift press on as a queued order', () => {
    const { input, calls, event } = harness('menu');
    input.press(command('eat'), { ...event, shiftKey: true });
    expect(calls).toContain(`command eat ${TARGETS.join(',')} queued`);
  });

  it('gives failure feedback when the whole army order is refused', () => {
    const { input, calls, event } = harness('menu', true, false);
    input.press(command('defenceMode'), event);
    expect(calls).toEqual(['closeMenu', `command defenceMode ${TARGETS.join(',')}`, 'cue fail']);
  });

  it('opens the profession list for the trade order, leaving the session open', () => {
    const { input, calls } = harness('menu');

    input.press(command('changeProfession'), { shiftKey: false, preventDefault() {}, stopPropagation() {} });

    expect(calls).toEqual(['cue confirm', 'openJobWindow']);
  });

  it('sends nothing for a greyed-out order and keeps the ring open, with the reason in its tip', () => {
    const { input, calls, event } = harness('menu');
    input.press(command('haveBoy'), event);
    input.hover(command('haveBoy'), { clientX: 30, clientY: 40 });
    expect(calls).toEqual(['cue fail', `tip fixture:misclogic:15 - ${WITHHELD_REASON} 30,40`]);
    expect(event.stopped).toBe(true);
  });

  it('ignores a press while the ring is closed, showing the list, or hidden', () => {
    for (const { mode, visible } of [
      { mode: 'closed', visible: true },
      { mode: 'jobs', visible: true },
      { mode: 'menu', visible: false },
    ] as const) {
      const { input, calls, event } = harness(mode, visible);

      input.press(command('sleep'), event);

      expect(calls).toEqual([]);
      expect(event.stopped).toBe(false);
    }
  });

  it('names the button beside the cursor, and hides the name off every button or with the ring closed', () => {
    const open = harness('menu');
    open.input.hover(command('sleep'), { clientX: 30, clientY: 40 });
    open.input.hover(null, null);
    expect(open.calls).toEqual(['tip fixture:misclogic:6 30,40', 'hideTip']);

    const closed = harness('closed');
    closed.input.hover(command('sleep'), { clientX: 30, clientY: 40 });
    expect(closed.calls).toEqual(['hideTip']);
  });
});
