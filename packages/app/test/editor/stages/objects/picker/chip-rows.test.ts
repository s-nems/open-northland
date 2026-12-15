// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layChipRows } from '../../../../../src/editor/stages/objects/picker/chip-rows.js';

type Observed = (entries: readonly { readonly contentRect: { readonly width: number } }[]) => void;

let observed: Observed = () => {};

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: Observed) {
        observed = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { status: 'loaded', ready: new Promise(() => {}) },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'fonts');
});

describe('rows of chips', () => {
  it('lays chips laid out alike at that width before without measuring the page', () => {
    const row = document.createElement('div');
    const chips = ['Wszystko', 'Przyroda', 'Zasoby'].map((word) => {
      const chip = document.createElement('button');
      chip.textContent = word;
      return chip;
    });
    row.append(...chips);
    let measured = 0;
    Object.defineProperty(row, 'clientWidth', {
      configurable: true,
      get: () => {
        measured++;
        return 100;
      },
    });
    // One row of words fits.
    Object.defineProperty(row, 'scrollWidth', { configurable: true, get: () => 100 });
    const rows = layChipRows(row, new AbortController().signal);
    const press = (at: number): void => {
      for (const [index, chip] of chips.entries()) chip.setAttribute('aria-pressed', String(index === at));
      rows.lay();
    };
    observed([{ contentRect: { width: 100 } }]);
    press(0);
    press(1);
    measured = 0;
    press(0);
    press(1);
    expect([measured, row.hasAttribute('data-natural')]).toEqual([0, true]);
    // Another width measures again.
    observed([{ contentRect: { width: 120 } }]);
    expect(measured).toBeGreaterThan(0);
  });
});
