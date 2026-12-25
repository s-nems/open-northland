// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/index.js';
import { createTopBar } from '../../../src/shell/top/bar.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
afterEach(() => document.body.replaceChildren());

describe("the top bar's map name", () => {
  it('is a field that renames the map on a commit, puts the name back on Esc, and keeps typing over a new name', () => {
    const renamed: string[] = [];
    const bar = createTopBar(words, document.createElement('nav'), (name) => renamed.push(name));
    document.body.append(bar.element);
    bar.setMapName('Dolina');
    const field = bar.element.querySelector<HTMLInputElement>('input.editor-mapname');
    if (field === null) throw new Error('the name is no field');
    expect([field.value, field.getAttribute('aria-label')]).toEqual(['Dolina', 'Nazwa mapy']);

    field.focus();
    field.value = 'Dolina rzeki';
    // The map changes under the field while it holds typing: the typing stays the author's.
    bar.setMapName('Dolina 2');
    expect(field.value).toBe('Dolina rzeki');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect([field.value, document.activeElement]).toEqual(['Dolina 2', field]);

    field.value = 'Wąwóz';
    field.dispatchEvent(new Event('change'));
    expect(renamed).toEqual(['Wąwóz']);
    // Until the map takes the name, the field shows the name it holds.
    expect(field.value).toBe('Dolina 2');
    bar.setMapName('Wąwóz');
    expect(field.value).toBe('Wąwóz');
  });

  it('puts the converter between the AI switch and play and shows when its panel is open', () => {
    const bar = createTopBar(words, document.createElement('nav'), () => {});
    document.body.append(bar.element);
    expect([bar.agent.nextElementSibling, bar.converter.nextElementSibling]).toEqual([
      bar.converter,
      bar.play,
    ]);
    expect([bar.converter.textContent, bar.converter.getAttribute('aria-pressed')]).toEqual([
      words.converter.title,
      'false',
    ]);
    bar.setConverterActive(true);
    expect(bar.converter.getAttribute('aria-pressed')).toBe('true');
  });

  it('refuses an empty name beside the field and keeps the name, and says the limit once the name reaches it', () => {
    const renamed: string[] = [];
    const bar = createTopBar(words, document.createElement('nav'), (name) => renamed.push(name));
    document.body.append(bar.element);
    bar.setMapName('Dolina');
    const field = bar.element.querySelector<HTMLInputElement>('input.editor-mapname');
    const refusal = bar.element.querySelector<HTMLElement>('.editor-mapname__refusal');
    if (field === null || refusal === null) throw new Error('the name field or its refusal is missing');
    // Spaces and characters a reader does not see make no name.
    field.value = ' \u200b\u2060 ';
    field.dispatchEvent(new Event('change'));
    expect([renamed, field.value, refusal.hidden, refusal.textContent]).toEqual([
      [],
      'Dolina',
      false,
      'Mapa musi mieć nazwę: zostaje poprzednia.',
    ]);
    // A joiner, a tag character or a direction mark belongs to the name and stays in it.
    field.value = ' \u{1F3F4}\u200d\u2620\ufe0f Piraci ';
    field.dispatchEvent(new Event('change'));
    expect(renamed).toEqual(['\u{1F3F4}\u200d\u2620\ufe0f Piraci']);
    field.value = 'x'.repeat(field.maxLength);
    field.dispatchEvent(new Event('input'));
    expect([field.maxLength, refusal.textContent]).toEqual([40, 'Nazwa mapy ma najwyżej 40 znaków.']);
    field.value = 'Wąwóz';
    field.dispatchEvent(new Event('input'));
    expect(refusal.hidden).toBe(true);
  });
});
