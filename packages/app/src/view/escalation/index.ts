import type { MapNotice } from '@open-northland/data';
import type { SimEvent } from '@open-northland/sim';
import type { MissionInfoRow } from '../../game/map/info-lines.js';
import { createCentreNotice } from '../../hud/dom/centre-notice.js';
import { formatMessage, messages } from '../../i18n/index.js';
import type { SessionHost } from '../../session/index.js';
import { createSiegeRows, siegeCountdownLines } from './countdown.js';
import {
  mapNoticesOf,
  NOTICE_SHOWN_MS,
  NoticeQueue,
  type NoticeShowing,
  noticeText,
  sameNotice,
} from './notices.js';

export interface SiegePresentationDeps {
  readonly host: Pick<SessionHost, 'mapEscalation'>;
  /** The localized name of the mode a map with a siege is, which the mode mark shows; null otherwise. */
  readonly modeTitle: string | null;
  readonly plane: HTMLElement;
  /** The map's own strings by id, in the player's map text language; the notices' words. */
  readonly mapText: (stringId: number) => string | undefined;
  /** The world renderer's attack night. */
  readonly setAttackNight: (on: boolean) => void;
  /** The goal slip's mode mark. */
  readonly setModeMark: (text: string | null) => void;
  /** Plays the attack's music once, unless it is still playing. */
  readonly playAttackMusic: () => void;
  readonly now: () => number;
  /** The seat whose rules' notices show; null for a viewer of every seat. */
  readonly seat: () => number | null;
}

/** How a map's siege and its rules' notices show: the siege's mode mark on the goal slip, the
 *  centre-screen notices of the siege and of the rules in one queue, the music and the night of an
 *  attack, and the siege's countdown lines at the head of the goal panel's rows. */
export interface SiegePresentation {
  onEvents(events: readonly SimEvent[]): void;
  /** Once a frame. */
  frame(): void;
  /** The goal panel's `rows` at `tick`, led by the countdown on a map with a siege. */
  infoRows(rows: readonly MissionInfoRow[], tick: number): readonly MissionInfoRow[];
  dispose(): void;
}

export function mountSiegePresentation(deps: SiegePresentationDeps): SiegePresentation {
  const queue = new NoticeQueue<MapNotice>(sameNotice);
  const banner = createCentreNotice(deps.plane, NOTICE_SHOWN_MS);
  const siegeRows = createSiegeRows();
  let night = false;
  let marked = false;
  let showing: NoticeShowing<MapNotice> | null = null;
  return {
    onEvents(events) {
      // A notice the map has no words for takes no turn on screen.
      for (const notice of mapNoticesOf(events, deps.seat()))
        if (noticeText(notice, deps.mapText) !== null) queue.push(notice);
      if (events.some((event) => event.kind === 'mapEscalationAttackLaunched')) deps.playAttackMusic();
    },
    frame() {
      if (!marked && deps.modeTitle !== null) {
        marked = true;
        deps.setModeMark(formatMessage(messages().hud.escalation.modeMark, { mode: deps.modeTitle }));
      }
      const running = deps.host.mapEscalation()?.attackRunning === true;
      if (running !== night) {
        night = running;
        deps.setAttackNight(running);
      }
      const next = queue.current(deps.now());
      if (next !== showing) {
        showing = next;
        // A fresh text for every showing, so a notice shown again restarts its fade.
        banner.show(next === null ? null : noticeText(next.notice, deps.mapText));
      }
    },
    infoRows(rows, tick) {
      const lines = siegeCountdownLines(deps.host.mapEscalation(), tick, messages().hud.escalation);
      return siegeRows(rows, lines);
    },
    dispose() {
      banner.dispose();
      deps.setAttackNight(false);
    },
  };
}
