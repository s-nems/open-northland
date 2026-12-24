import { playerSwatchHex } from '@open-northland/content/catalog/roster';
import { messages } from '@open-northland/i18n';
import { seatColourOf } from '@open-northland/lockstep';
import { isDeletedPlayerNick } from '@open-northland/net-protocol';
import type { ReplayDocument } from '@open-northland/world/session/save-files/replay';
import type { NetChatLine } from '../../../hud/network/model.js';

/** What a playback shows of the room its recording was played in. */
export interface PlaybackRoom {
  /** The nick of the person who played a seat. */
  readonly nickOf: (player: number) => string | undefined;
  readonly chat: readonly NetChatLine[];
}

/** The recorded room as the HUD reads a live one: a speaker's line takes the colour of their seat. */
export function playbackRoomOf({
  descriptor,
  players,
  chat,
}: Pick<ReplayDocument, 'descriptor' | 'players' | 'chat'>): PlaybackRoom {
  const colourOf = seatColourOf(descriptor);
  const nicks = new Map(
    players.map(({ seat, nick }) => [seat, isDeletedPlayerNick(nick) ? messages().ranking.deleted : nick]),
  );
  const colours = new Map(players.map(({ seat, nick }) => [nick, playerSwatchHex(colourOf(seat))]));
  return {
    nickOf: (player) => nicks.get(player),
    chat: chat.map(({ from, text, at, tick }) => {
      const color = colours.get(from);
      return { from, text, at, tick, ...(color === undefined ? {} : { color }) };
    }),
  };
}
