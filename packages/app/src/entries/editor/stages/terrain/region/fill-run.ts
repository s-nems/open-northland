import type { FillRun } from '@open-northland/editor/terrain';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../../../i18n/index.js';
import { openEditorDialog } from '../../../shell/dialog.js';

/** The progress dialog's width in design px. An editor design value. */
const DIALOG_WIDTH = 420;
const PERCENT = 100;

export interface FillRunDeps {
  readonly words: EditorMessages['terrain']['fill'];
  /** The dialog's title: what the fill does. */
  readonly title: string;
  readonly scale: number;
  /** Runs `step` before the next frame is drawn. */
  readonly nextFrame: (step: () => void) => void;
  /** The fill ended, written or taken back. */
  readonly ended: (written: boolean) => void;
}

/**
 * Writes `run` to its end. A fill of one band is written at once; a larger one is written a band a
 * frame under a dialog that says how far it is and whose „Anuluj”, Esc or close medallion takes
 * back what it wrote. Returns what ends it early, as when the editor closes.
 */
export function writeFill(run: FillRun, deps: FillRunDeps): () => void {
  if (run.bands === 1) {
    run.end();
    deps.ended(true);
    return () => {};
  }
  let ended = false;
  const finish = (written: boolean): void => {
    if (ended) return;
    ended = true;
    if (written) run.end();
    else run.cancel();
    deps.ended(written);
  };
  const dialog = openEditorDialog({
    title: deps.title,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: () => finish(false),
  });
  const progress = element('p', '');
  progress.setAttribute('role', 'status');
  const note = element('p', 'editor-note');
  write(note, deps.words.runningNote);
  const cancel = button('on-button');
  write(cancel, deps.words.cancel);
  cancel.addEventListener('click', () => dialog.close());
  dialog.body.append(progress, note, cancel);
  const show = (): void => {
    write(
      progress,
      formatMessage(deps.words.progress, { percent: Math.floor((PERCENT * run.written) / run.bands) }),
    );
  };
  const step = (): void => {
    if (ended) return;
    if (run.next()) {
      show();
      deps.nextFrame(step);
      return;
    }
    finish(true);
    dialog.close();
  };
  show();
  deps.nextFrame(step);
  return () => dialog.close();
}
