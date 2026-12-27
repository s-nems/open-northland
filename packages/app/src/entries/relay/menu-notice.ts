import { type BootNoticeAction, mountBootNotice } from '@open-northland/client-shell/boot/progress';
import { formatMessage, messages } from '@open-northland/i18n';
import { menuSearch } from '@open-northland/platform/url-params';
import { swapToEntry } from '../../launch.js';
import type { KeptView } from './kept-view.js';
import type { KeptSeat } from './seat-surrender.js';

/** A reason's own full stop, which `seatKept` puts after the clause itself. */
const SENTENCE_END = /[.。]$/u;

/** The notice a relayed entry ends on, with a way back to the menu that takes the notice with it. */
export function mountReturnToMenuNotice(title: string, detail: string): void {
  mountHaltNotice(title, detail, { seat: null, view: null, ranked: false });
}

export interface HaltNoticeOptions {
  /** The seat the relay still holds for this client; the notice then offers Retry and Leave. */
  readonly seat: KeptSeat | null;
  /** The control groups kept for this room, forgotten once no seat is left to come back to. */
  readonly view: KeptView | null;
  /** The game is a ranked match, which leaving loses. */
  readonly ranked: boolean;
}

/** The notice a relayed game halts on. Without a kept seat its one way out is the menu. */
export function mountHaltNotice(
  title: string,
  detail: string,
  { seat, view, ranked }: HaltNoticeOptions,
): void {
  const copy = messages();
  const { seatKept, seatKeptRanked } = copy.networkRelay;
  if (seat === null) view?.set(null);
  let remove = (): void => undefined;
  let leaving = false;
  const toMenu = (): void => void swapToEntry(menuSearch(), remove);
  const actions: readonly BootNoticeAction[] =
    seat === null
      ? [{ label: copy.hud.returnToMenu, onClick: toMenu }]
      : [
          {
            label: copy.networkRelay.retry,
            onClick: () => {
              if (!leaving) seat.retry();
            },
          },
          {
            label: copy.networkRelay.leaveGame,
            onClick: () => {
              if (leaving) return;
              leaving = true;
              view?.set(null);
              void seat.leave().finally(toMenu);
            },
          },
        ];
  const text =
    seat === null
      ? detail
      : formatMessage(ranked ? seatKeptRanked : seatKept, { reason: detail.replace(SENTENCE_END, '') });
  remove = mountBootNotice(title, text, actions);
}
