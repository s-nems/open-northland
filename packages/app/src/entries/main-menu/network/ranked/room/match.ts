import { formatMessage, messages } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import { isolated, rankedRematch, rankedResult, shortTime } from '../../../../../hud/ranked/model.js';
import { node } from '../../../dom.js';
import { button } from '../../room/controls.js';

const CLOCK_STEP_MS = 1000;

interface MatchPanelDeps {
  readonly nick: string;
  /** Asks for another match, or takes the wish back. */
  readonly onRematch: (wanted: boolean) => void;
}

/** The match of this room for a player who is not in its world: it runs without them, or it is over. */
export function matchPanel({ nick, onRematch }: MatchPanelDeps) {
  const copy = messages().rankedGame.result;
  const root = node('section', 'network-room__card network-match');
  const title = node('h3');
  title.tabIndex = -1;
  title.setAttribute('role', 'status');
  const outcome = node('p');
  const points = node('p', 'network-room__muted');
  const wish = node('p');
  wish.setAttribute('role', 'status');
  const closes = node('p', 'network-room__muted');
  let asked = false;
  let shown: RankedSession | null = null;
  const rematch = button(copy.rematch, () => onRematch(!asked));
  root.append(title, outcome, points, wish, closes, rematch);

  function tick(): void {
    const state = shown === null ? null : rankedRematch(shown, performance.now());
    say(closes, state?.kind === 'open' ? formatMessage(copy.closes, { time: shortTime(state.seconds) }) : '');
  }
  const timer = setInterval(tick, CLOCK_STEP_MS);
  return {
    root,
    focus: () => title.focus(),
    update(session: RankedSession, connected: boolean): void {
      const over = session.room?.phase === 'decided';
      shown = over ? session : null;
      title.textContent = over ? copy.over : messages().networkRanked.match.running;
      const result = over ? rankedResult(session, nick) : null;
      say(outcome, result?.sentence ?? '');
      say(points, result?.note ?? '');
      const state = over ? rankedRematch(session, performance.now()) : null;
      asked = state?.kind === 'open' && state.asked;
      const other = isolated(session.opponent?.name ?? '');
      say(
        wish,
        state?.kind === 'gone'
          ? formatMessage(copy.gone, { nick: other })
          : asked
            ? formatMessage(copy.asked, { nick: other })
            : state?.kind === 'open' && state.wanted !== null
              ? formatMessage(copy.wanted, { nick: other })
              : '',
      );
      rematch.hidden = state?.kind !== 'open';
      rematch.disabled = !connected;
      rematch.textContent = asked ? copy.withdraw : copy.rematch;
      rematch.classList.toggle('network-room__button--primary', !asked);
      tick();
    },
    dispose: () => clearInterval(timer),
  };
}

function say(line: HTMLElement, text: string): void {
  line.textContent = text;
  line.hidden = text === '';
}
