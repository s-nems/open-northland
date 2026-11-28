// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSystemModal } from '../../../../src/hud/dom/system/modal.js';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('holds no keys once the page dropped it open, so the page below hears them again', () => {
  const scope = new AbortController();
  const escaped = vi.fn();
  const modal = createSystemModal({
    hud: { element: document.createElement('div'), currentScale: () => 1 },
    panel: () => document.body,
    escape: escaped,
    dismiss: () => undefined,
    signal: scope.signal,
  });
  const heard = vi.fn();
  window.addEventListener('keydown', heard);
  const press = (): void => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  };
  modal.open();
  press();
  expect([escaped.mock.calls.length, heard.mock.calls.length]).toEqual([1, 0]);
  document.body.replaceChildren();
  press();
  expect([escaped.mock.calls.length, heard.mock.calls.length]).toEqual([1, 1]);
  window.removeEventListener('keydown', heard);
  scope.abort();
});
