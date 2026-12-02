import type { FillRun } from '@open-northland/editor/terrain';
import { diag } from '../../../../diag/index.js';
import { button, element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';

/** The progress dialog's width in design px. An editor design value. */
const DIALOG_WIDTH = 420;
const PERCENT = 100;

/** How a fill ended: written as one step, taken back by the author, or taken back after a band failed. */
export type FillEnd = 'written' | 'cancelled' | 'failed';

export interface FillRunDeps {
  readonly words: EditorMessages['terrain']['fill'];
  /** The dialog's title: what the fill does. */
  readonly title: string;
  readonly scale: number;
  /** Runs `step` before the next frame is drawn. */
  readonly nextFrame: (step: () => void) => void;
  /** A fill of more than one band begins: the editor holds still until it ends. */
  readonly began: () => void;
  /** The fill ended, its dialog closed. */
  readonly ended: (end: FillEnd) => void;
}

/** Reports a band or an end that threw; its stroke took back what it wrote. */
function reportFailure(error: unknown): void {
  diag.error('content', `a fill of a selection failed and was taken back (${String(error)})`);
}

/**
 * Writes `run` to its end. A fill of one band is written at once; a larger one is written a band a
 * frame under a dialog that says how far it is and whose „Anuluj”, Esc or close medallion takes
 * back what it wrote, as a band that throws does. Returns what ends it early, as when the editor
 * closes.
 */
export function writeFill(run: FillRun, deps: FillRunDeps): () => void {
  if (run.bands === 1) {
    let end: FillEnd = 'written';
    try {
      run.end();
    } catch (error) {
      reportFailure(error);
      end = 'failed';
    }
    deps.ended(end);
    return () => {};
  }
  deps.began();
  let end: FillEnd | null = null;
  const dialog = openEditorDialog({
    title: deps.title,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: () => {
      if (end === null) {
        end = 'cancelled';
        run.cancel();
      }
      deps.ended(end);
    },
  });
  const progress = element('p', '');
  progress.setAttribute('role', 'status');
  const note = noteLine(deps.words.runningNote);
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
    if (end !== null) return;
    try {
      if (run.next()) {
        show();
        deps.nextFrame(step);
        return;
      }
      run.end();
      end = 'written';
    } catch (error) {
      reportFailure(error);
      run.cancel();
      end = 'failed';
    }
    dialog.close();
  };
  show();
  deps.nextFrame(step);
  return () => dialog.close();
}
