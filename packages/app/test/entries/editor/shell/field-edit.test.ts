// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followFieldEdit } from '../../../../src/entries/editor/shell/field-edit.js';
import { watchFieldTyping } from '../../../../src/entries/editor/shell/keys.js';
import { showStored, writeStored } from '../../../../src/entries/editor/shell/stored-text.js';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** The field edit followed on the page, with every answer it gave. */
function followed() {
  const signal = new AbortController().signal;
  const told: boolean[] = [];
  followFieldEdit(window, watchFieldTyping(window, signal), (pending) => told.push(pending), signal);
  return told;
}

function field<Tag extends 'input' | 'textarea'>(tag: Tag, type?: string): HTMLElementTagNameMap[Tag] {
  const made = document.body.appendChild(document.createElement(tag));
  if (type !== undefined && made instanceof HTMLInputElement) made.type = type;
  made.focus();
  return made;
}

const fire = (target: EventTarget, type: string): boolean =>
  target.dispatchEvent(new Event(type, { bubbles: true }));
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('an edit in progress in a field', () => {
  it('holds from the first typing until the field commits it, on Enter or when it loses the keyboard', async () => {
    const told = followed();
    const name = field('input', 'text');
    fire(name, 'input');
    await settled();
    expect(told).toEqual([true]);
    fire(name, 'change');
    await settled();
    expect(told).toEqual([true, false]);

    fire(name, 'input');
    await settled();
    name.blur();
    await settled();
    expect(told).toEqual([true, false, true, false]);
  });

  it('never holds for a search or a field that sets a tool', async () => {
    const told = followed();
    fire(field('input', 'search'), 'input');
    await settled();
    const brush = field('input', 'number');
    brush.dataset.toolSetting = '';
    fire(brush, 'input');
    await settled();
    expect(told).toEqual([]);
  });

  it("ends once Esc puts the map's text back, which the field's own key handler does", async () => {
    // A browser runs the microtasks a listener queued before the next listener runs.
    vi.stubGlobal('queueMicrotask', (run: () => void) => run());
    const told = followed();
    const text = field('textarea');
    showStored(text, 'Fiord');
    text.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') writeStored(text, 'Fiord');
    });
    text.value = 'Fiord X';
    fire(text, 'input');
    await settled();
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settled();
    expect(told).toEqual([true, false]);
  });
});
