import type { MapNotice, SimEvent } from '@open-northland/sim';
import { type CentreNoticeText, createCentreNotice } from '../../hud/dom/centre-notice.js';

/** The centre-screen notices a batch of sim events raises for a viewer of `seat`, in order: a rule's
 *  for that seat or every seat. A viewer of every seat (null) sees each. */
export function mapNoticesOf(events: readonly SimEvent[], seat: number | null): MapNotice[] {
  const out: MapNotice[] = [];
  for (const event of events) {
    if (event.kind !== 'missionNotice') continue;
    if (seat === null || event.seat === null || event.seat === seat) out.push(event.notice);
  }
  return out;
}

export const sameNotice = (a: MapNotice, b: MapNotice): boolean =>
  a.title === b.title && a.detail === b.detail;

/** The notice's words from the map's string table; null when the table lacks its title. A detail the
 *  table lacks is left out. */
export function noticeText(
  notice: MapNotice,
  mapText: (stringId: number) => string | undefined,
): CentreNoticeText | null {
  const title = mapText(notice.title);
  if (title === undefined) return null;
  const detail = notice.detail === undefined ? undefined : mapText(notice.detail);
  return detail === undefined ? { title } : { title, detail };
}

/** How long one notice stands, fade in and out included; foundation.css animates over the same. */
export const NOTICE_SHOWN_MS = 5000;

/** One showing of a notice: a notice shown again is a new showing, so its fade starts over. */
interface NoticeShowing<T> {
  readonly notice: T;
  readonly sinceMs: number;
}

/** Notices shown one at a time, each for {@link NOTICE_SHOWN_MS}, the rest waiting in order. `same`
 *  tells two notices apart. */
export class NoticeQueue<T> {
  private readonly waiting: T[] = [];
  private shown: NoticeShowing<T> | null = null;

  constructor(private readonly same: (a: T, b: T) => boolean = Object.is) {}

  /** Queue `notice`, unless the same one already waits. */
  push(notice: T): void {
    if (!this.waiting.some((waiting) => this.same(waiting, notice))) this.waiting.push(notice);
  }

  /** The showing standing at `nowMs`, null while none waits. */
  current(nowMs: number): NoticeShowing<T> | null {
    if (this.shown !== null && nowMs - this.shown.sinceMs >= NOTICE_SHOWN_MS) this.shown = null;
    if (this.shown === null) {
      const next = this.waiting.shift();
      if (next !== undefined) this.shown = { notice: next, sinceMs: nowMs };
    }
    return this.shown;
  }
}

export interface ScriptNoticesDeps {
  readonly plane: HTMLElement;
  /** The map's own strings by id, in the player's map text language; the notices' words. */
  readonly mapText: (stringId: number) => string | undefined;
  readonly now: () => number;
  /** The seat whose rules' notices show; null for a viewer of every seat. */
  readonly seat: () => number | null;
}

/** The centre-screen notices a map's rules show, one at a time in the order they were raised. */
export interface ScriptNotices {
  onEvents(events: readonly SimEvent[]): void;
  /** Once a frame. */
  frame(): void;
  dispose(): void;
}

export function mountScriptNotices(deps: ScriptNoticesDeps): ScriptNotices {
  const queue = new NoticeQueue<MapNotice>(sameNotice);
  const banner = createCentreNotice(deps.plane, NOTICE_SHOWN_MS);
  let showing: NoticeShowing<MapNotice> | null = null;
  return {
    onEvents(events) {
      // A notice the map has no words for takes no turn on screen.
      for (const notice of mapNoticesOf(events, deps.seat()))
        if (noticeText(notice, deps.mapText) !== null) queue.push(notice);
    },
    frame() {
      const next = queue.current(deps.now());
      if (next !== showing) {
        showing = next;
        // A fresh text for every showing, so a notice shown again restarts its fade.
        banner.show(next === null ? null : noticeText(next.notice, deps.mapText));
      }
    },
    dispose() {
      banner.dispose();
    },
  };
}
