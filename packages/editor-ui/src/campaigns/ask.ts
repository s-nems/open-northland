import { openEditorDialog } from '../controls/dialog.js';
import { keyboardBackToOpener } from '../controls/keyboard-back.js';
import { noteLine } from '../controls/note.js';

/** Design px, an editor design value. */
const QUESTION_WIDTH = 460;

/** A question's words: its title and its two buttons. */
export interface CampaignQuestion {
  readonly title: string;
  readonly cancel: string;
  readonly confirm: string;
}

/** Asks `question` over the window; false for every way out but its primary button. */
export function askAboutCampaign(
  question: CampaignQuestion,
  text: string,
  options: { readonly scale: number; readonly danger: boolean },
): Promise<boolean> {
  return new Promise((resolve) => {
    const back = keyboardBackToOpener();
    const asked = openEditorDialog({
      title: question.title,
      width: QUESTION_WIDTH,
      scale: options.scale,
      closed: () => {
        back();
        // The primary button closes the dialog before it runs: its answer comes first.
        queueMicrotask(() => resolve(false));
      },
      actions: {
        cancel: question.cancel,
        primary: { label: question.confirm, run: () => resolve(true) },
        startOn: 'cancel',
        ...(options.danger ? { danger: true } : {}),
      },
    });
    asked.body.append(noteLine(text));
  });
}

/** Tells `text` in a window of its own, for a screen that is gone. */
export function tellAboutCampaign(title: string, text: string, scale: number): void {
  const closed = keyboardBackToOpener();
  openEditorDialog({ title, width: QUESTION_WIDTH, scale, closed }).body.append(noteLine(text));
}
