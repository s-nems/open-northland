// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { refusalNaming } from '../../../../src/content/map/refusal-text.js';
import type { ImportedMap } from '../../../../src/entries/editor/library/protocol.js';
import {
  type ConvertedDialogDeps,
  openConvertedDialog,
} from '../../../../src/entries/editor/map-file/converted-dialog.js';
import type { ConvertedNote } from '../../../../src/entries/editor/map-file/converted-note.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
beforeEach(() => {
  // Test files share the page, so another file's dialog may still stand in it.
  document.body.replaceChildren();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => document.body.replaceChildren());

const MAP: ImportedMap = {
  mapId: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  title: { pol: 'Dolina' },
  renamed: false,
  refused: null,
  players: [],
  siegeLeftOut: false,
};
/** A map whose first seat has no unit, the draft a converted original most often is. */
const DRAFT: ImportedMap = {
  ...MAP,
  refused: {
    stage: 'playable',
    refusals: [{ reason: 'playable.personSeatWithoutUnit', params: { seat: 0 } }],
    omitted: 0,
  },
};

/** „Mapa wczytana” open over the page for `note`. */
function opened(note: Partial<ConvertedNote>, deps: Partial<ConvertedDialogDeps> = {}): HTMLDialogElement {
  openConvertedDialog({
    words,
    scale: 1,
    note: {
      map: MAP,
      notes: { lost: [], keptAsText: 0, resolved: [], changed: [{ kind: 'roads' }] },
      lone: false,
      ...note,
    },
    tag: 'pl',
    language: 'pol',
    seats: refusalNaming([], false),
    showFix: () => undefined,
    closed: () => undefined,
    ...deps,
  });
  const dialog = document.querySelector('dialog');
  if (dialog === null) throw new Error('no dialog');
  return dialog;
}

describe('„Mapa wczytana”', () => {
  it('says the copy is in „Moje mapy”', () => {
    expect(opened({}).textContent).toContain('„Moich mapach”');
  });

  it('names a draft’s player as the editor names it', () => {
    const seats = { number: (seat: number) => seat, name: () => 'niebieski', editor: false };
    expect(opened({ map: DRAFT }, { seats }).textContent).toContain(
      'Gracz 0 (niebieski) nie ma żadnej jednostki.',
    );
  });

  it('lists what did not carry over apart from the lines kept as text, and says where those are', () => {
    const dialog = opened({
      notes: { lost: [{ kind: 'skippedUnits', count: 3 }], keptAsText: 2, resolved: [], changed: [] },
    });
    const sections = [...dialog.querySelectorAll('.editor-mapfile__heading')].map((heading) => {
      let text = '';
      for (
        let at = heading.nextElementSibling;
        at !== null && at.tagName !== 'H3';
        at = at.nextElementSibling
      )
        if (!at.classList.contains('editor-dialog__foot')) text += at.textContent;
      return [heading.textContent, text];
    });
    expect(sections.map(([title]) => title)).toEqual(['Nie przeniesiono', 'Zachowano jako tekst']);
    const [lost, kept] = sections.map(([, lines]) => lines ?? '');
    expect(lost).toContain('Pominięte budynki');
    expect(lost).not.toContain('jako tekst');
    expect(kept).toContain(': 2.');
    expect(kept).toContain('„Sprawdzenie” je wymienia');
  });

  it('names each rule line the conversion left out or replaced, by its rule and the words the original wrote', () => {
    const dialog = opened({
      notes: {
        lost: [{ kind: 'resolvedLines', count: 3 }],
        keptAsText: 0,
        resolved: [
          { rule: 4, list: 'actions', tokens: ['Disable All'], reason: 'unknownOpcode', became: 'dropped' },
          {
            rule: 0,
            list: 'conditions',
            tokens: ['NumberOfHumansNearPos', '100', '65'],
            reason: 'unknownOpcode',
            became: 'always',
          },
          {
            rule: 7,
            list: 'conditions',
            tokens: ['Population', '1001', '0'],
            reason: 'playerNotASeat',
            became: 'never',
          },
        ],
        changed: [],
      },
    });
    const lines = [...dialog.querySelectorAll('.editor-mapfile__lines li')].map((line) => line.textContent);
    expect(lines).toEqual([
      expect.stringContaining(': 3.'),
      'Reguła 5, skutek Disable All: pominięty, bo gra nie może go wykonać.',
      'Reguła 1, warunek NumberOfHumansNearPos 100 65: zapisany jako „od razu”, bo gra zawsze uznaje go za spełniony.',
      'Reguła 8, warunek Population 1001 0: zapisany jako „nigdy”, bo gra nigdy nie uznaje go za spełniony.',
    ]);
  });

  it('labels the way to a draft’s fix for what it opens, and offers it for a draft alone', () => {
    let shown = 0;
    const dialog = opened({ map: DRAFT }, { showFix: () => (shown += 1) });
    const labels = (within: Element) =>
      [...within.querySelectorAll('.editor-dialog__foot button')].map((each) => each.textContent);
    expect(labels(dialog)).toEqual(['Otwórz Sprawdzenie', 'OK']);
    dialog.querySelector<HTMLButtonElement>('.editor-dialog__foot button')?.click();
    expect([shown, dialog.open]).toEqual([1, false]);
    document.body.replaceChildren();
    expect(labels(opened({}))).toEqual(['OK']);
  });
});
