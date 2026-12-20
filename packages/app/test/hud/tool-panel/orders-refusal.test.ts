// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createOrdersRefusal } from '../../../src/hud/tool-panel/orders-refusal.js';

describe('orders refusal', () => {
  it('stands a line with the reason, refuses the construction entry and drops what was held once per refusal', () => {
    const plane = document.createElement('div');
    const marks: (string | null)[] = [];
    let drops = 0;
    const refusal = createOrdersRefusal({
      plane,
      nav: { setUnavailable: (_id, reason) => marks.push(reason) },
      dropHeld: () => {
        drops += 1;
      },
    });
    const line = plane.querySelector<HTMLElement>('.on-refusal-line');
    expect(line?.hidden).toBe(true);

    refusal.set('Defeated');
    refusal.set('Defeated');
    expect(refusal.reason()).toBe('Defeated');
    expect(line?.hidden).toBe(false);
    expect(line?.textContent).toBe('Defeated');
    expect(drops).toBe(1);

    refusal.set(null);
    expect(line?.hidden).toBe(true);
    expect(marks).toEqual(['Defeated', null]);
    expect(drops).toBe(1);
    refusal.dispose();
    expect(plane.querySelector('.on-refusal-line')).toBeNull();
  });
});
