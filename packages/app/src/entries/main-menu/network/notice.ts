import { nextPaint } from '@open-northland/client-shell/next-paint';
import {
  MAP_DELIVERY_PATIENCE_MINUTES,
  MapFilesDamagedError,
  MapFilmsLeftOutError,
  MapNotDeliveredError,
  type MapVerifyNotice,
} from '@open-northland/content/transfer/index';
import { formatMessage, messages } from '@open-northland/i18n';
import { relayFailureText } from '../../../net/relay-reason.js';
import { node } from '../dom.js';

/** The line that tells the player what became of what they do. `inRoom` says it in the room, where one is on the
 *  screen instead of the line. */
export function screenNotice(inRoom: (text: string) => boolean) {
  const copy = messages().network;
  const element = node('div', 'network-menu__notice');
  element.setAttribute('role', 'status');
  const tell = (text: string, action: HTMLElement | null = null): void => {
    element.textContent = text;
    if (action !== null) element.append(' ', action);
    element.hidden = inRoom(text);
  };
  /** Takes `text` away, if it is what stands there. */
  const untell = (text: string): void => {
    if (element.textContent === text) tell('');
  };
  const verifying: MapVerifyNotice = {
    async show() {
      tell(copy.verifyingMap);
      await nextPaint();
    },
    hide: () => untell(copy.verifyingMap),
  };
  return {
    element,
    tell,
    untell,
    /** Tells it where the player sees it, wherever in the lobby they are. */
    show(text: string, action: HTMLElement | null = null): void {
      tell(text, action);
      element.scrollIntoView?.({ block: 'nearest' });
    },
    failure: (error: unknown): void => tell(failureText(error)),
    verifying,
  };
}
export type ScreenNotice = ReturnType<typeof screenNotice>;

function failureText(error: unknown): string {
  const copy = messages().network;
  if (error instanceof MapFilesDamagedError) return copy.mapFilesDamaged;
  if (error instanceof MapFilmsLeftOutError) {
    const leftOut = {
      damaged: copy.mapFilmsDamaged,
      tooLarge: copy.mapFilmsTooLarge,
      notReceived: copy.mapFilmsNotReceived,
    } as const satisfies Record<MapFilmsLeftOutError['reason'], string>;
    return leftOut[error.reason];
  }
  const reason =
    error instanceof MapNotDeliveredError
      ? formatMessage(copy.mapNotDelivered, { minutes: MAP_DELIVERY_PATIENCE_MINUTES })
      : relayFailureText(error);
  return formatMessage(copy.failed, { reason });
}
