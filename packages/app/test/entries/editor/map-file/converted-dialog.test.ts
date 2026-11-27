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
    note: { map: MAP, notes: { lost: [], changed: [{ kind: 'roads' }] }, lone: false, ...note },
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
});
