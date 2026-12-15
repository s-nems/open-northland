// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { keepKeyboardOnPanel } from '../../../../src/editor/shell/frame/panel-keyboard.js';

describe('keepKeyboardOnPanel', () => {
  it('gives the panel the keyboard the page holds after a press on the map, while the panel takes it', () => {
    // Another file of the worker may leave a control holding the keyboard.
    document.body.replaceChildren();
    (document.activeElement as HTMLElement | null)?.blur();
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const panel = document.body.appendChild(document.createElement('div'));
    const tile = panel.appendChild(document.createElement('button'));
    let holds = false;
    const lifetime = new AbortController();
    keepKeyboardOnPanel(canvas, panel, () => holds, lifetime.signal);
    canvas.dispatchEvent(new Event('pointerup'));
    expect(document.activeElement).toBe(document.body);
    holds = true;
    canvas.dispatchEvent(new Event('pointerup'));
    expect(document.activeElement).toBe(panel);
    // A control that kept the keyboard keeps it.
    tile.focus();
    canvas.dispatchEvent(new Event('pointerup'));
    expect(document.activeElement).toBe(tile);
    lifetime.abort();
    document.body.replaceChildren();
  });

  it('keeps the keyboard on the panel through a press on the map, never on a control', () => {
    document.body.replaceChildren();
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const panel = document.body.appendChild(document.createElement('div'));
    const field = panel.appendChild(document.createElement('input'));
    const lifetime = new AbortController();
    keepKeyboardOnPanel(canvas, panel, () => true, lifetime.signal);
    const press = (): boolean => !canvas.dispatchEvent(new MouseEvent('mousedown', { cancelable: true }));
    panel.focus();
    expect(press()).toBe(true);
    field.focus();
    expect(press()).toBe(false);
    lifetime.abort();
    document.body.replaceChildren();
  });
});
