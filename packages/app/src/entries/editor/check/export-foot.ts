import type { ProblemRow } from '@open-northland/editor/check';
import { button, element, isDisabled, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../i18n/index.js';

/** The Check stage's foot (UI.md "Sprawdzenie"): what a file of the map is for, or that it is a draft
 *  while the game refuses the map, and „Zapisz do pliku”. */
export interface ExportFoot {
  readonly element: HTMLElement;
  /** Says what the file is now: a draft while rows of `rows` block play. */
  show(rows: readonly ProblemRow[]): void;
}

/** `save` writes the open map's file; the button waits for it to end. */
export function createExportFoot(
  words: EditorMessages['check']['foot'],
  tag: string,
  save: () => Promise<void>,
): ExportFoot {
  const foot = element('footer', 'editor-stage__foot');
  const note = element('p', 'editor-note');
  const press = button('on-button on-button--primary editor-stage__foot-action');
  setTip(press, words.tip);
  press.addEventListener('click', () => {
    if (isDisabled(press)) return;
    setDisabled(press, true);
    void save().finally(() => setDisabled(press, false));
  });
  foot.append(note, press);
  return {
    element: foot,
    show(rows) {
      const blocking = rows.filter((row) => row.blocksPlay).length;
      write(
        note,
        blocking === 0
          ? words.note
          : formatMessage(pluralForm(blocking, words.draftNote, tag), { count: blocking }),
      );
      write(press, blocking === 0 ? words.save : words.saveDraft);
    },
  };
}
