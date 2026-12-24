import { formatMessage, messages } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import { node } from '../../../dom.js';
import { isolated } from '../../../ranked/format.js';
import { button } from '../../room/controls.js';

interface MatchPanelDeps {
  /** Asks for another match, or takes the wish back. */
  readonly onRematch: (wanted: boolean) => void;
}

/** The match of this room for a player who is not in its world: it runs without them, or it is over. */
export function matchPanel({ onRematch }: MatchPanelDeps) {
  const copy = messages().networkRanked.match;
  const root = node('section', 'network-room__card network-match');
  const title = node('h3');
  title.tabIndex = -1;
  title.setAttribute('role', 'status');
  const outcome = node('p');
  const wish = node('p', 'network-room__muted');
  wish.setAttribute('role', 'status');
  let wanted = false;
  const rematch = button(copy.rematch, () => onRematch(!wanted));
  root.append(title, outcome, wish, rematch);
  return {
    root,
    focus: () => title.focus(),
    update({ room, self, opponent, decided }: RankedSession, connected: boolean): void {
      const over = room?.phase === 'decided';
      title.textContent = over ? copy.over : copy.running;
      const names = [self, opponent];
      const winner = names.find((player) => player?.nick === decided?.winner)?.name ?? decided?.winner;
      outcome.textContent =
        !over || decided === null
          ? ''
          : winner == null
            ? copy.noResult
            : formatMessage(copy.won, { nick: isolated(winner) });
      outcome.hidden = outcome.textContent === '';
      const there = opponent?.inside === true;
      wanted = self?.ready === true;
      const nick = isolated(opponent?.name ?? '');
      wish.textContent = !over
        ? ''
        : !there
          ? formatMessage(copy.gone, { nick })
          : wanted
            ? formatMessage(copy.asked, { nick })
            : opponent.ready
              ? formatMessage(copy.wants, { nick })
              : '';
      wish.hidden = wish.textContent === '';
      rematch.hidden = !over || !there;
      rematch.disabled = !connected;
      rematch.textContent = wanted ? copy.withdraw : copy.rematch;
      rematch.classList.toggle('network-room__button--primary', !wanted);
    },
  };
}
