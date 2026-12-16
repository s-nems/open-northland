import { formatMessage, type Messages, messages } from '@open-northland/i18n';
import type { SpeedBarLook } from '../hud/dom/system/bar.js';
import { formatRoomSpeed } from '../hud/network/text.js';
import { presetAtOrBelow, UNLIMITED_GAME_SPEED } from '../hud/tool-panel/game-speed.js';

/** The delivered speed averages a second or less, good to about a tenth; more digits would overstate it. */
const TENTHS = 10;

/** The speed bar's look while a local game sustains less than its requested speed: the preset it
 *  reaches pressed and dimmed, the title naming both speeds. Null while it keeps up. */
export function shortfallLook(
  delivered: number | null,
  requested: number,
  devSpeeds = false,
): SpeedBarLook | null {
  // Unlimited asks for no pace to fall short of.
  if (delivered === null || requested === UNLIMITED_GAME_SPEED) return null;
  return {
    kind: 'slowed',
    title: formatMessage(messages().hud.speedShortfall, {
      delivered: formatRoomSpeed(Math.round(delivered * TENTHS) / TENTHS),
      requested: formatRoomSpeed(requested),
    }),
    pressed: presetAtOrBelow(delivered, devSpeeds),
  };
}

/** {@link shortfallLook} for a caller that asks every frame: the same look until its figure to the
 *  tenth, the request or the language moved. */
export function createShortfallLook(
  devSpeeds = false,
): (delivered: number | null, requested: number) => SpeedBarLook | null {
  let shownTenths: number | null | undefined;
  let shownRequested = 0;
  let shownCopy: Messages | null = null;
  let look: SpeedBarLook | null = null;
  return (delivered, requested) => {
    const tenths = delivered === null ? null : Math.round(delivered * TENTHS);
    const copy = messages();
    if (tenths !== shownTenths || requested !== shownRequested || copy !== shownCopy) {
      shownTenths = tenths;
      shownRequested = requested;
      shownCopy = copy;
      look = shortfallLook(delivered, requested, devSpeeds);
    }
    return look;
  };
}
