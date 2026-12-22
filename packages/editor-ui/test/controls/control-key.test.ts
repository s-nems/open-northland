// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { KEY_ATTRIBUTE, keepingKeyFocus } from '../../src/controls/control-key.js';

afterEach(() => {
  document.body.replaceChildren();
});

describe('the keyboard in a part drawn anew', () => {
  const root = () => {
    const made = document.createElement('section');
    made.tabIndex = -1;
    document.body.append(made);
    const draw = (...keys: string[]) =>
      keepingKeyFocus(made, () =>
        made.replaceChildren(
          ...keys.map((key) => {
            const control = document.createElement('button');
            control.setAttribute(KEY_ATTRIBUTE, key);
            return control;
          }),
        ),
      );
    const focus = (key: string) => made.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`)?.focus();
    const held = () =>
      document.activeElement === made ? 'root' : document.activeElement?.getAttribute(KEY_ATTRIBUTE);
    return { draw, focus, held };
  };

  it('stays on its control, and elsewhere where it was elsewhere', () => {
    const { draw, focus, held } = root();
    draw('unit.label', 'unit.links.assign');
    expect(document.activeElement).toBe(document.body);
    focus('unit.links.assign');
    draw('unit.links.assign', 'unit.label');
    expect(held()).toBe('unit.links.assign');
  });

  it('goes from a removed row to the row beside it, then to what is left of its part, then to the whole', () => {
    const { draw, focus, held } = root();
    draw('unit.label', 'unit.links.remove.0', 'unit.links.remove.1', 'unit.links.assign');
    focus('unit.links.remove.1');
    draw('unit.label', 'unit.links.remove.0', 'unit.links.assign');
    expect(held()).toBe('unit.links.remove.0');
    draw('unit.label', 'unit.links.assign');
    expect(held()).toBe('unit.links.assign');
    draw('unit.label');
    expect(held()).toBe('root');
  });
});
