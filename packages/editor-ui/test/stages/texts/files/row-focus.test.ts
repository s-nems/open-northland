// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { keepingRowFocus } from '../../../../src/stages/texts/files/row-focus.js';

afterEach(() => {
  document.body.replaceChildren();
});

describe('the keyboard in a table of files drawn anew', () => {
  const table = (rows: string) => {
    const root = document.createElement('div');
    root.innerHTML = `<button id="add"></button><table><tbody>${rows}</tbody></table>`;
    document.body.append(root);
    const body = root.querySelector('tbody');
    const add = root.querySelector<HTMLElement>('#add');
    if (body === null || add === null) throw new Error('no table');
    return {
      body,
      focus: (selector: string) => body.querySelector<HTMLElement>(selector)?.focus(),
      draw: (next: string) =>
        keepingRowFocus(body, add, () => {
          body.innerHTML = next;
        }),
      held: () => document.activeElement?.id,
    };
  };
  const file = (id: string) =>
    `<tr data-asset="${id}" id="${id}" tabindex="-1"><td></td><td><button id="${id}-look"></button><button id="${id}-remove"></button></td></tr>`;

  it('stays on the row or on the button of its file, and goes to the fallback with a row that went', () => {
    const { focus, draw, held } = table(file('a') + file('b'));
    draw(file('a') + file('b'));
    expect(document.activeElement).toBe(document.body);
    focus('#b');
    draw(file('b') + file('a'));
    expect(held()).toBe('b');
    focus('#b-remove');
    draw(file('a') + file('b'));
    expect(held()).toBe('b-remove');
    draw(file('a'));
    expect(held()).toBe('add');
  });

  it('stays in a field laid again, with what was marked in it', () => {
    const { body, draw } = table('<tr data-asset="a"><td><input value="wiosna"></td></tr>');
    const row = body.querySelector('tr');
    const field = body.querySelector('input');
    field?.focus();
    field?.setSelectionRange(1, 3);
    keepingRowFocus(body, document.body, () => {
      if (row === null) return;
      row.remove();
      field?.setSelectionRange(0, 0);
      body.append(row);
    });
    expect(document.activeElement).toBe(field);
    expect([field?.selectionStart, field?.selectionEnd]).toEqual([1, 3]);
    draw('');
    expect(document.activeElement?.id).toBe('add');
  });

  it('goes from subtitles taken off to the button that adds them, and stays on a refusal said again', () => {
    const subtitles = (action: string, id: string) =>
      `<tr data-subtitles="f"><td><button data-language="pl" data-action="${action}" id="${id}"></button></td></tr>`;
    const { focus, draw, held } = table(subtitles('remove', 'off'));
    focus('#off');
    draw(subtitles('add', 'on'));
    expect(held()).toBe('on');
    const refusal = (id: string) => `<tr data-refused="f"><td><button id="${id}"></button></td></tr>`;
    draw(refusal('said'));
    expect(held()).toBe('add');
    focus('#said');
    draw(refusal('again'));
    expect(held()).toBe('again');
  });
});
