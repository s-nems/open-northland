import { playerSwatchHex } from '@open-northland/content/catalog/roster';
import type { RoomView } from '@open-northland/net-protocol';

/** The ground a chat nick is drawn on: the log over the map and the lobby's card are dark, the
 *  network window's parchment light. */
export type ChatGround = 'dark' | 'light';

const DARK_GROUND_MIN_LIGHTNESS = 0.7;
const LIGHT_GROUND_MAX_LIGHTNESS = 0.5;
/** The OKLCH lightness a seat colour is clamped to so the nick reads: on a dark ground the dark seats
 *  (black, navy, maroon) lift, on a light one the pale seats (yellow, neon, white) sink. */
const NICK_LIGHTNESS: Readonly<Record<ChatGround, string>> = {
  dark: `max(l, ${DARK_GROUND_MIN_LIGHTNESS})`,
  light: `min(l, ${LIGHT_GROUND_MAX_LIGHTNESS})`,
};

/** The CSS colour of a nick whose seat colour is `seatColor`, drawn on `ground`. */
export function nickColor(seatColor: string, ground: ChatGround): string {
  return `oklch(from ${seatColor} ${NICK_LIGHTNESS[ground]} c h)`;
}

/** The CSS colour of the seat `nick` holds in `room`; null for an observer or a stranger. */
export function seatColorOf(room: RoomView | null, nick: string): string | null {
  const seat = room?.members.find((member) => member.nick === nick)?.seat;
  const color = room?.seats.find((row) => row.player === seat)?.color;
  return color === undefined ? null : playerSwatchHex(color);
}
