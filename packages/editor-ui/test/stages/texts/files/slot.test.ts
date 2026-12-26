// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../../../src/i18n/index.js';
import { createFileSlot, type FileSlotView } from '../../../../src/stages/texts/files/slot.js';

const EMPTY: FileSlotView = {
  choices: [],
  chosen: null,
  url: null,
  converting: false,
  progress: null,
  poster: null,
  refusals: [],
  playing: false,
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('a film slot', () => {
  it('hands the keyboard on as its buttons take each other’s place, and leaves it where another control holds it', async () => {
    const words = (await loadEditorMessages('pol')).texts.files;
    const context = () => ({
      words,
      listJoiner: ', ',
      names: { pol: 'Polski', eng: 'English', ger: '', rus: '', ita: '', chs: '', cht: '' },
      localeTag: 'pl',
      pageName: () => '',
      placeName: () => '',
      filmName: () => '',
    });
    const slot = createFileSlot(context, { kind: 'film', watch: () => {} }, 'Film', {
      pick: () => {},
      upload: () => {},
      dismiss: () => {},
    });
    const outside = document.createElement('button');
    document.body.append(slot.element, outside);
    slot.show(EMPTY);
    const add = [...slot.element.querySelectorAll('button')].find((each) => each.textContent === words.add);
    add?.focus();
    expect(document.activeElement).toBe(add);
    slot.show({ ...EMPTY, converting: true, progress: { key: 1, text: 'konwersja' } });
    expect(document.activeElement?.textContent).toBe(words.films.cancel);
    slot.show(EMPTY);
    expect(document.activeElement).toBe(add);
    slot.show({ ...EMPTY, poster: 1 });
    expect(document.activeElement?.textContent).toBe(words.films.posterChoose);
    outside.focus();
    slot.show({ ...EMPTY, converting: true, progress: { key: 2, text: 'konwersja' } });
    expect(document.activeElement).toBe(outside);
  });
});
