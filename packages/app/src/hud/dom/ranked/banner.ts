import { formatMessage, messages } from '@open-northland/i18n';
import { RANKED_PAUSES } from '@open-northland/net-protocol';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import { type RankedHold, shortTime } from '../../ranked/model.js';
import { isolated } from '../../ranked/words.js';
import './ranked.css';

export interface RankedBannerActions {
  readonly resume: () => void;
  readonly takeWin: () => void;
  readonly keepWaiting: () => void;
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
        detail: pause.either,
        seconds: null,
        actions: [{ label: pause.resume, primary: true, run: actions.resume }],
      };
    case 'away': {
      const time = shortTime(hold.seconds);
      const nick = isolated(hold.nick);
      const [key, title, waits] = hold.slow
        ? (['slow', away.slowTitle, away.slow] as const)
        : hold.loads
          ? (['loads', away.loadsTitle, away.waits] as const)
          : (['away', away.title, away.waits] as const);
      return {
        key: hold.gaveUp ? `${key}:gaveUp` : key,
        title: formatMessage(title, { nick }),
        detail: formatMessage(hold.gaveUp ? away.waitsGivenUp : waits, { nick, time }),
        seconds: null,
        actions: [],
      };
    }
    case 'claim': {
      const takeWin = { label: away.takeWin, primary: true, run: actions.takeWin };
      const waits = hold.seconds === null;
      return {
        key: `${waits ? 'kept' : 'claim'}${hold.slow ? ':slow' : ''}`,
        title: formatMessage(hold.slow ? away.slowTitle : away.claimTitle, { nick: isolated(hold.nick) }),
        detail: waits ? away.kept : formatMessage(away.claimAsk, { time: shortTime(hold.seconds ?? 0) }),
        seconds: null,
        actions: waits
          ? [takeWin]
          : [takeWin, { label: away.keepWaiting, primary: false, run: actions.keepWaiting }],
      };
    }
    case 'awaited': {
      if (hold.alone)
        return {
          key: 'awaited:alone',
          title: away.ownTitle,
          detail: away.opponentLeft,
          seconds: null,
          actions: [],
        };
      const waits = hold.slow ? away.ownSlow : away.ownWaits;
      return {
        key: `awaited:${hold.slow ? 'slow' : 'loads'}${hold.over ? ':over' : ''}`,
        title: hold.slow ? away.ownSlowTitle : away.ownTitle,
        detail: hold.over ? away.ownOver : formatMessage(waits, { time: shortTime(hold.seconds) }),
        seconds: null,
        actions: [],
      };
    }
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

/** The buttons of a state, which stay while it does: neither the focus on one nor a click is lost to a new one. */
export function createStateActions(className: string): {
  readonly element: HTMLElement;
  /** Whether another state began, or the last one ended. */
  show(content: BannerContent | null): boolean;
} {
  const row = element('div', className);
  row.hidden = true;
  let shown: string | null = null;
  return {
    element: row,
    show(content) {
      const key = content?.key ?? null;
      if (key === shown) return false;
      shown = key;
      const actions = content?.actions ?? [];
      row.replaceChildren(
        ...actions.map(({ label, primary, run }) => {
          const node = button(`on-button${primary ? ' on-button--primary' : ''}`);
          node.textContent = label;
          node.addEventListener('click', run);
          return node;
        }),
      );
      row.hidden = actions.length === 0;
      return true;
    },
  };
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
  const buttons = createStateActions('on-ranked-banner__actions');
  // Its times tick every second, so a screen reader hears each state once, as it begins.
  const spoken = element('p', 'on-ranked-spoken');
  spoken.setAttribute('role', 'status');
  text.setAttribute('aria-hidden', 'true');
  count.setAttribute('aria-hidden', 'true');
  root.append(text, count, buttons.element);
  plane.append(root, spoken);

  return {
    show(content) {
      setHidden(root, content === null);
      if (buttons.show(content))
        write(spoken, [content?.title, content?.detail, content?.seconds].filter(Boolean).join(' '));
      if (content === null) return;
      write(title, content.title);
      write(detail, content.detail ?? '');
      setHidden(detail, content.detail === null);
      write(count, String(content.seconds ?? ''));
      setHidden(count, content.seconds === null);
    },
    dispose() {
      root.remove();
      spoken.remove();
    },
  };
}
