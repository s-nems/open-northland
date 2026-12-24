import { formatMessage, messages } from '@open-northland/i18n';
import { RANKED_PAUSES } from '@open-northland/net-protocol';
import { element } from '@open-northland/ui/parts/dom';
import { isolated, type RankedHold, shortTime } from '../../ranked/model.js';
import './ranked.css';

/** How long a resumed game counts down, said before anybody presses. The relay's `COUNTDOWN_MS`, which a
 *  test pins. */
export const RESUME_COUNTDOWN_SECONDS = 5;

export interface RankedBannerActions {
  readonly resume: () => void;
  readonly takeWin: () => void;
  readonly keepWaiting: () => void;
  readonly showResult: () => void;
}

export interface BannerContent {
  /** Names the state: its buttons, and the focus on one, stay while it does. */
  readonly key: string;
  readonly title: string;
  readonly detail: string | null;
  /** Counted down in large figures. */
  readonly seconds: number | null;
  readonly actions: readonly {
    readonly label: string;
    readonly primary: boolean;
    readonly run: () => void;
  }[];
}

/** The banner of what holds the match up; none for the start, which has its own card. */
export function holdBanner(hold: RankedHold, actions: RankedBannerActions): BannerContent | null {
  const { pause, away } = messages().rankedGame;
  switch (hold.kind) {
    case 'countdown':
      return hold.cause === 'start'
        ? null
        : { key: 'countdown', title: pause.resumesIn, detail: null, seconds: hold.seconds, actions: [] };
    case 'paused':
      return {
        key: 'paused',
        title:
          hold.by === null
            ? pause.plain
            : formatMessage(pause.by, {
                nick: isolated(hold.by.nick),
                used: hold.by.used,
                all: RANKED_PAUSES,
              }),
        detail: formatMessage(pause.either, { seconds: RESUME_COUNTDOWN_SECONDS }),
        seconds: null,
        actions: [{ label: pause.resume, primary: true, run: actions.resume }],
      };
    case 'away':
      return {
        key: 'away',
        title: formatMessage(away.title, { nick: isolated(hold.nick) }),
        detail: formatMessage(hold.early ? away.waitsEarly : away.waits, { time: shortTime(hold.seconds) }),
        seconds: null,
        actions: [],
      };
    case 'claim': {
      const takeWin = { label: away.takeWin, primary: true, run: actions.takeWin };
      const waits = hold.seconds === null;
      return {
        key: waits ? 'kept' : 'claim',
        title: formatMessage(away.claimTitle, { nick: isolated(hold.nick) }),
        detail: waits ? away.kept : formatMessage(away.claimAsk, { time: shortTime(hold.seconds ?? 0) }),
        seconds: null,
        actions: waits
          ? [takeWin]
          : [takeWin, { label: away.keepWaiting, primary: false, run: actions.keepWaiting }],
      };
    }
    case 'awaited':
      return {
        key: 'awaited',
        title: away.ownTitle,
        detail: formatMessage(away.ownWaits, { time: shortTime(hold.seconds) }),
        seconds: null,
        actions: [],
      };
    case 'behind':
      return {
        key: 'behind',
        title: away.behindTitle,
        detail: away.behind,
        seconds: null,
        actions: [],
      };
  }
}

/** One line of the match's state under the top bar, with what the player can do about it. */
export interface RankedBanner {
  show(content: BannerContent | null): void;
  dispose(): void;
}

export function createRankedBanner(plane: HTMLElement): RankedBanner {
  const root = element('section', 'on-ranked-banner on-panel');
  root.hidden = true;
  const text = element('div', 'on-ranked-banner__text');
  const title = element('p', 'on-ranked-banner__title');
  const detail = element('p', 'on-ranked-banner__detail');
  text.append(title, detail);
  const count = element('p', 'on-ranked-banner__count');
  const buttons = element('div', 'on-ranked-banner__actions');
  // Its times tick every second, so a screen reader hears each state once, as it begins.
  const spoken = element('p', 'on-ranked-spoken');
  spoken.setAttribute('role', 'status');
  text.setAttribute('aria-hidden', 'true');
  count.setAttribute('aria-hidden', 'true');
  root.append(text, count, buttons);
  plane.append(root, spoken);
  let key = '';

  return {
    show(content) {
      root.hidden = content === null;
      if (content === null) {
        key = '';
        spoken.textContent = '';
        return;
      }
      if (title.textContent !== content.title) title.textContent = content.title;
      const line = content.detail ?? '';
      if (detail.textContent !== line) detail.textContent = line;
      detail.hidden = content.detail === null;
      count.hidden = content.seconds === null;
      const figure = String(content.seconds ?? '');
      if (count.textContent !== figure) count.textContent = figure;
      if (content.key === key) return;
      key = content.key;
      spoken.textContent = [content.title, content.detail, content.seconds].filter(Boolean).join(' ');
      buttons.replaceChildren(
        ...content.actions.map(({ label, primary, run }) => {
          const button = element('button', `on-button${primary ? ' on-button--primary' : ''}`);
          button.type = 'button';
          button.textContent = label;
          button.addEventListener('click', run);
          return button;
        }),
      );
      buttons.hidden = content.actions.length === 0;
    },
    dispose() {
      root.remove();
      spoken.remove();
    },
  };
}
