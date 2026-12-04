// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createPlanSeats, type PlanSeat } from '../../../../src/editor/shell/view-bar/plans.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

afterEach(() => document.body.replaceChildren());

describe('the computer plans toggle', () => {
  it('starts with no seat picked, picks a seat from its list and is pressed while a picked seat holds a plan', async () => {
    const words = await loadEditorMessages('eng');
    const frame = document.body.appendChild(document.createElement('div'));
    let seats: readonly PlanSeat[] = [
      { seat: 1, label: 'player 1 (red)', colour: 0xff0000 },
      { seat: 3, label: 'player 3 (blue)', colour: 0x0000ff },
    ];
    let changes = 0;
    const plans = createPlanSeats({
      words: words.shell.plans,
      frame,
      seats: () => seats,
      changed: () => {
        changes += 1;
      },
      place: (control) => {
        frame.append(control);
        return (shown) => {
          control.hidden = !shown;
        };
      },
    });
    plans.setShown(true);
    expect([plans.picked().size, plans.control.getAttribute('aria-pressed')]).toEqual([0, 'false']);

    plans.control.click();
    const rows = [...plans.list.body.querySelectorAll<HTMLButtonElement>('.editor-viewbar__row')];
    expect(rows.map((row) => row.textContent)).toEqual(['player 1 (red)', 'player 3 (blue)']);
    rows[1]?.click();
    expect([...plans.picked()]).toEqual([3]);
    expect([changes, rows[1]?.getAttribute('aria-pressed')]).toEqual([1, 'true']);
    expect(plans.control.getAttribute('aria-pressed')).toBe('true');

    // A picked seat that lost its plan keeps its pick but draws nothing, so the toggle shows off.
    seats = seats.slice(0, 1);
    plans.setShown(true);
    expect(plans.control.getAttribute('aria-pressed')).toBe('false');
    plans.setShown(false);
    expect(plans.control.hidden).toBe(true);
  });
});
