// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createSearchField } from '../../../../src/entries/editor/shell/search-field.js';
import { TIP_ATTRIBUTE } from '../../../../src/hud/dom/parts/dom.js';

describe('the search field', () => {
  it('drops its tip while the author types in it, and shows it again once the field is left or emptied', () => {
    const field = createSearchField(
      { placeholder: '', label: 'Szukaj', tip: 'Szuka w nazwie' },
      '',
      () => {},
    );
    document.body.append(field.element);
    const tip = () => field.element.getAttribute(TIP_ATTRIBUTE);
    field.input.focus();
    expect(tip()).toBe('Szuka w nazwie');
    field.input.value = 'buk';
    field.input.dispatchEvent(new Event('input'));
    expect(tip()).toBeNull();
    field.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect([field.input.value, tip()]).toEqual(['', 'Szuka w nazwie']);
    field.input.value = 'buk';
    field.input.dispatchEvent(new Event('input'));
    field.input.blur();
    expect(tip()).toBe('Szuka w nazwie');
    document.body.replaceChildren();
  });
});
