import { messages } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import { opponentGone, rankedResult } from '../../../../../hud/ranked/model.js';
import { node } from '../../../dom.js';

/** The match of this room for a player who is not in its world: it runs without them, or it is over. */
export function matchPanel(nick: string) {
  const root = node('section', 'network-room__card network-match');
  const title = node('h3');
  title.tabIndex = -1;
  const outcome = node('p');
  const points = node('p', 'network-room__muted');
  const gone = node('p', 'network-room__muted');
  for (const spoken of [title, gone]) spoken.setAttribute('role', 'status');
  root.append(title, outcome, points, gone);

  return {
    root,
    focus: () => title.focus(),
    update(session: RankedSession): void {
      const over = session.room?.phase === 'decided';
      title.textContent = over ? messages().rankedGame.result.over : messages().networkRanked.match.running;
      const result = over ? rankedResult(session, nick) : null;
      say(outcome, result?.sentence ?? '');
      say(points, result?.note ?? '');
      say(gone, (over ? opponentGone(session) : null) ?? '');
    },
  };
}

function say(line: HTMLElement, text: string): void {
  line.textContent = text;
  line.hidden = text === '';
}
