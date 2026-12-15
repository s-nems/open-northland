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
    keepKeyboardOnPanel(canvas, panel, () => holds, 'drawn', lifetime.signal);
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
    keepKeyboardOnPanel(canvas, panel, () => true, 'hidden', lifetime.signal);
    const press = (): boolean => !canvas.dispatchEvent(new MouseEvent('mousedown', { cancelable: true }));
    panel.focus();
    expect(press()).toBe(true);
    field.focus();
    expect(press()).toBe(false);
    lifetime.abort();
    document.body.replaceChildren();
  });

  it('lets the keyboard go through a press only where that changes the ring the panel shows', () => {
    document.body.replaceChildren();
    const lifetime = new AbortController();
    /** A map and a panel whose ring shows while `showing` says so, and a press on the map that tells
     *  whether it kept the keyboard, the button let up after it as the browser does. */
    const pressing = (ring: 'drawn' | 'hidden') => {
      const canvas = document.body.appendChild(document.createElement('canvas'));
      const panel = document.body.appendChild(document.createElement('div'));
      let showing = true;
      const matches = panel.matches.bind(panel);
      Object.defineProperty(panel, 'matches', {
        value: (selector: string) => (selector === ':focus-visible' ? showing : matches(selector)),
      });
      keepKeyboardOnPanel(canvas, panel, () => true, ring, lifetime.signal);
      const press = (ringAfter: boolean): boolean => {
        const kept = !canvas.dispatchEvent(new MouseEvent('mousedown', { cancelable: true }));
        if (!kept) {
          panel.blur();
          showing = ringAfter;
        }
        canvas.dispatchEvent(new Event('pointerup'));
        return kept;
      };
      return { panel, press, show: (now: boolean) => (showing = now) };
    };
    // Given back by a key with its ring, the panel lets the first press take the keyboard and learns
    // the browser drops the ring then; it keeps it through the next, until a key shows the ring again.
    const ringed = pressing('drawn');
    ringed.panel.focus();
    expect([ringed.press(false), ringed.press(false)]).toEqual([false, true]);
    ringed.show(true);
    expect(ringed.press(false)).toBe(false);
    // Where the browser keeps the ring of a panel given the keyboard back, letting it go changes nothing.
    const kept = pressing('drawn');
    kept.panel.focus();
    expect([kept.press(true), kept.press(true), kept.press(true)]).toEqual([false, true, true]);
    // A panel that draws no ring keeps the keyboard through every press.
    const plain = pressing('hidden');
    plain.panel.focus();
    expect([plain.press(false), plain.press(false)]).toEqual([true, true]);
    lifetime.abort();
    document.body.replaceChildren();
  });
});
