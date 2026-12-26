import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RankedPlayer } from '@open-northland/data';
import { FIELD_KEYS_ATTRIBUTE } from '@open-northland/ui/hotkeys';
import { node } from '../../dom.js';
import { menuSettings } from '../../settings/state.js';
import '../ranking.css';
import { reportForm } from './report.js';

export interface ReportDialog {
  open(): void;
  close(): void;
}

/** The report of one player of a match, over a finished game. What was written in it stays while it is put
 *  away. `sent` runs once the server took it. */
export function reportDialog(
  api: Pick<RankedApi, 'report'>,
  match: string,
  player: Pick<RankedPlayer, 'id' | 'name'>,
  sent: () => void,
): ReportDialog {
  const dialog = node('dialog', 'ranking-report-window');
  const root = node('div', 'main-menu ranking');
  // The game under the dialog hears none of the keys pressed in it.
  root.setAttribute(FIELD_KEYS_ATTRIBUTE, '');
  const close = (): void => {
    dialog.close();
    dialog.remove();
  };
  const form = reportForm(api, match, [player], {
    onClose: close,
    onSent() {
      sent();
      close();
    },
  });
  root.append(form);
  dialog.append(root);
  dialog.setAttribute('aria-labelledby', form.getAttribute('aria-labelledby') ?? '');
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    close();
  });
  // A close the browser asks for by other means than the key above.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  return {
    open() {
      if (dialog.open) return;
      root.style.setProperty('--ui-factor', String(menuSettings().uiScaleFactor));
      document.body.append(dialog);
      dialog.showModal();
      form.querySelector('input')?.focus();
    },
    close,
  };
}
