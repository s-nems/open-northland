import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import {
  MAX_RANKED_REPORT_NOTE,
  RANKED_REPORT_REASONS,
  type RankedMatch,
  type RankedPlayer,
  type RankedReportReason,
} from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import type { Failure } from '../notice.js';
import { nameOf } from '../player.js';

/** Whom the viewer may report: the players of the match but themselves and a deleted account. */
export function reportable({ players }: Pick<RankedMatch, 'players'>, viewer: string) {
  return players.filter(({ id, name }) => id !== viewer && name !== null);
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

let forms = 0;

/** A short form about one player of a match. `onClose` runs when the player puts it away. */
export function reportForm(
  api: Pick<RankedApi, 'report'>,
  match: string,
  players: readonly Pick<RankedPlayer, 'id' | 'name'>[],
  { onSent, onClose }: { readonly onSent: () => void; readonly onClose: () => void },
): HTMLFormElement {
  const copy = messages().ranking.report;
  const group = `ranking-report-${++forms}`;
  const form = node('form', 'ranking-panel ranking-report');
  const title = node('h2', 'ranking-title', copy.title);
  title.id = group;
  const [only] = players.length === 1 ? players : [];
  if (only !== undefined) title.append(': ', node('bdi', '', nameOf(only)));
  form.setAttribute('aria-labelledby', title.id);

  const choices = <Value extends string>(
    legend: string,
    name: string,
    options: readonly { readonly value: Value; readonly label: string }[],
  ) => {
    const field = node('fieldset', 'ranking-report__choices');
    field.append(node('legend', '', legend));
    const inputs = options.map(({ value, label }, index) => {
      const input = node('input');
      input.type = 'radio';
      input.name = `${group}-${name}`;
      input.checked = index === 0;
      const row = node('label');
      row.append(input, node('bdi', '', label));
      field.append(row);
      return { input, value };
    });
    const chosen = (): Value | undefined => inputs.find(({ input }) => input.checked)?.value;
    return { field, chosen };
  };
  const who = choices(
    messages().ranking.columns.player,
    'player',
    players.map((player) => ({ value: player.id, label: nameOf(player) })),
  );
  const why = choices<RankedReportReason>(
    copy.reason,
    'reason',
    RANKED_REPORT_REASONS.map((value) => ({ value, label: copy.reasons[value] })),
  );
  const noteField = node('label', 'ranking-report__note');
  const note = node('textarea');
  note.rows = 3;
  note.maxLength = MAX_RANKED_REPORT_NOTE;
  noteField.append(node('span', '', copy.note), note);
  const status = node('p', 'ranking-message');
  status.setAttribute('role', 'status');
  status.hidden = true;
  const actions = node('div', 'ranking-actions');
  const send = node('button', 'main-menu__primary', copy.send);
  const cancel = node('button', 'main-menu__ghost', copy.cancel);
  cancel.type = 'button';
  cancel.addEventListener('click', onClose);
  actions.append(send, cancel);
  form.append(title, ...(only === undefined ? [who.field] : []), why.field, noteField, status, actions);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const player = who.chosen();
    const reason = why.chosen();
    if (player === undefined || reason === undefined || send.disabled) return;
    send.disabled = true;
    send.textContent = copy.sending;
    status.hidden = true;
    void api.report(match, { player, reason, note: note.value.trim() }).then((answer) => {
      if (answer.ok) {
        onSent();
        return;
      }
      send.disabled = false;
      send.textContent = copy.send;
      status.textContent = failureText(answer.error);
      status.hidden = false;
    });
  });
  return form;
}
