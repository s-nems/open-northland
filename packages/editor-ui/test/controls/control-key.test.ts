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

  it('goes from a removed row to the same control of the next row, else of the one before, else to the whole', () => {
    const { draw, focus, held } = root();
    const row = (good: string) =>
      ['less', 'count', 'more', 'remove'].map((part) => `unit.stock.${good}.${part}`);
    draw('unit.label', ...row('wood'), ...row('stone'), ...row('iron'), 'unit.stock.add');
    focus('unit.stock.stone.remove');
    draw('unit.label', ...row('wood'), ...row('iron'), 'unit.stock.add');
    expect(held()).toBe('unit.stock.iron.remove');
    draw('unit.label', ...row('wood'), 'unit.stock.add');
    expect(held()).toBe('unit.stock.wood.remove');
    draw('unit.label', 'unit.stock.add');
    expect(held()).toBe('root');
  });

  it('never goes from a numbered row’s control to another one of its list', () => {
    const { draw, focus, held } = root();
    draw('unit.links.remove.0', 'unit.links.remove.1', 'unit.links.add.0');
    focus('unit.links.remove.1');
    draw('unit.links.remove.0', 'unit.links.add.0');
    expect(held()).toBe('unit.links.remove.0');
    focus('unit.links.add.0');
    draw('unit.links.remove.0');
    expect(held()).toBe('root');
  });

  it('goes from a reset that went to the field it reset, not to another field’s reset', () => {
    const { draw, focus, held } = root();
    draw('unit.hitpoints', 'unit.hitpoints.reset', 'unit.scale', 'unit.scale.reset');
    focus('unit.scale.reset');
    draw('unit.hitpoints', 'unit.hitpoints.reset', 'unit.scale');
    expect(held()).toBe('unit.scale');
  });
});
