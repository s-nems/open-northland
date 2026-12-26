import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import {
  MAX_RANKED_REPORT_NOTE,
  RANKED_REPORT_REASONS,
  type RankedPlayer,
  type RankedReportReason,
} from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { FIELD_KEYS_ATTRIBUTE } from '@open-northland/ui/hotkeys';
import { node } from '../../dom.js';
import { menuSettings } from '../../settings/state.js';
import type { Failure } from '../notice.js';
import { nameOf } from '../player.js';
import './report-dialog.css';

export interface ReportDialog {
  open(): void;
  close(): void;
}

function failureText({ error }: Failure): string {
  const copy = messages().ranking.report;
  switch (error) {
    case 'signedOut':
      return copy.signedOut;
    case 'rateLimited':
      return copy.tooMany;
    // The relay may still have to hand over a match that just ended.
    case 'notFound':
      return copy.notYet;
    default:
      return copy.failed;
  }
}

/** One of `options` as radio buttons, the first chosen. */
function choices<Value extends string>(
  legend: string,
  options: readonly { readonly value: Value; readonly label: string }[],
) {
  const field = node('fieldset', 'ranking-report__choices');
  field.append(node('legend', 'account-field__label', legend));
  const inputs = options.map(({ value, label }, index) => {
    const input = node('input');
    input.type = 'radio';
    input.name = legend;
    input.checked = index === 0;
    const row = node('label');
    row.append(input, node('bdi', '', label));
    field.append(row);
    return { input, value };
  });
  return { field, chosen: (): Value | undefined => inputs.find(({ input }) => input.checked)?.value };
}

/** The report of one of `players` of a match, over a finished game or the match's page. What was written in
 *  it stays while it is put away. `sent` runs once the server took it and the dialog is gone. */
export function reportDialog(
  api: Pick<RankedApi, 'report'>,
  match: string,
  players: readonly Pick<RankedPlayer, 'id' | 'name'>[],
  sent: () => void,
): ReportDialog {
  const copy = messages().ranking.report;
  // Over a game there is no menu to take the interface scale from.
  const host = node('div', 'main-menu ranking-report-host');
  // The game under the dialog hears none of the keys pressed in it.
  host.setAttribute(FIELD_KEYS_ATTRIBUTE, '');
  const dialog = node('dialog', 'account-window');
  const title = node('h2', 'account-window__title', copy.title);
  title.id = 'ranking-report-title';
  const [only] = players.length === 1 ? players : [];
  if (only !== undefined) title.append(': ', node('bdi', '', nameOf(only)));
  dialog.setAttribute('aria-labelledby', title.id);
  const head = node('header', 'account-window__head');
  head.append(title);

  const form = node('form', 'account-window__body');
  const who = choices(
    messages().ranking.columns.player,
    players.map((player) => ({ value: player.id, label: nameOf(player) })),
  );
  const why = choices<RankedReportReason>(
    copy.reason,
    RANKED_REPORT_REASONS.map((value) => ({ value, label: copy.reasons[value] })),
  );
  const noteField = node('label', 'account-field');
  const line = node('span', 'account-field__line');
  const note = node('textarea', 'account-field__input');
  note.rows = 3;
  note.maxLength = MAX_RANKED_REPORT_NOTE;
  line.append(note);
  noteField.append(node('span', 'account-field__label', copy.note), line);
  const status = node('p', 'account-form__alert');
  status.setAttribute('role', 'status');
  const actions = node('div', 'ranking-report__actions');
  const send = node('button', 'main-menu__primary', copy.send);
  const cancel = node('button', 'main-menu__ghost', copy.cancel);
  cancel.type = 'button';
  cancel.addEventListener('click', () => close());
  actions.append(send, cancel);
  form.append(...(only === undefined ? [who.field] : []), why.field, noteField, status, actions);
  dialog.append(head, form);
  host.append(dialog);

  const close = (): void => {
    dialog.close();
    host.remove();
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const player = who.chosen();
    const reason = why.chosen();
    if (player === undefined || reason === undefined || send.disabled) return;
    send.disabled = true;
    send.textContent = copy.sending;
    status.textContent = '';
    void api.report(match, { player, reason, note: note.value.trim() }).then((answer) => {
      if (answer.ok) {
        close();
        sent();
        return;
      }
      send.disabled = false;
      send.textContent = copy.send;
      status.textContent = failureText(answer.error);
    });
  });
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
      host.style.setProperty('--ui-factor', String(menuSettings().uiScaleFactor));
      document.body.append(host);
      dialog.showModal();
      form.querySelector('input')?.focus();
    },
    close,
  };
}
