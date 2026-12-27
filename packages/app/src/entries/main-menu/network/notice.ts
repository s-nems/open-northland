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

/** What tells the player what became of what they do. It stands where the player looks: over the lobby, in the way
 *  in, or where no server is there. `inRoom` says it in the room, where one is on the screen instead. */
export function screenNotice(inRoom: (text: string) => boolean) {
  const copy = messages().network;
  const element = node('div', 'network-notice');
  element.setAttribute('role', 'status');
  let said = '';
  let asksForMore = false;
  const tell = (text: string, action: HTMLElement | null = null): void => {
    said = text;
    asksForMore = action !== null;
    element.replaceChildren(...(text === '' ? [] : [node('span', '', text)]));
    if (action !== null) element.append(action);
    element.hidden = inRoom(text);
  };
  /** Takes `text` away, if it is what stands there. */
  const untell = (text: string): void => {
    if (said === text) tell('');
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
    /** Takes away what asks nothing of the player. */
    settle(): void {
      if (!asksForMore) tell('');
    },
    /** Puts it in `slot`, unless it is there: a button in it would lose the keyboard. */
    place(slot: HTMLElement): void {
      if (element.parentElement !== slot) slot.prepend(element);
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
