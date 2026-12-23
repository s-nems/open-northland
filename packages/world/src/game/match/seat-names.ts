import type { LoweredMapScript, MapTextLanguage } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import type { ComputerDifficulty, GameSession } from '@open-northland/lockstep';
import { playerNameMap } from '../map/roster.js';
import { computerLevelsOf } from './session-roles.js';

/** A seat's number as the player reads it: from one, as the lobby numbers the seats. */
export function seatNumber(player: number): number {
  return player + 1;
}

/** What a seat without a name is called: "Player 2". */
export function numberedSeat(player: number): string {
  return formatMessage(messages().hud.matchRankSeat, { n: seatNumber(player) });
}

/** `name` with the computer's level beside it, "Wikingowie 1 (Trudny)". */
export function withComputerLevel(name: string, level: ComputerDifficulty): string {
  const copy = messages();
  return formatMessage(copy.hud.computerSeat, { name, level: copy.mainMenu.lobby.difficulty[level] });
}

/** The nick of the person sitting a seat, before the seat's name: "Seba (Wikingowie 1)". */
export function withSeatNick(nick: string, name: string): string {
  return formatMessage(messages().hud.seatNick, { nick, name });
}

/**
 * A seat's name in play: the map's authored name, with the lobby level beside it for a computer seat,
 * so two computers of one people stay apart. A seat a person sits in now leads with their nick; once
 * they leave it or turn to watching, it goes back to the map's name. An unnamed seat takes the lobby's
 * label, numbered from one, beside a computer's level or a nick; an unnamed person's seat without a nick
 * stays `undefined` for the HUD to number.
 */
export function seatNameMap(
  session: Pick<GameSession, 'seats'>,
  script: Pick<LoweredMapScript, 'players'> | null,
  lang: MapTextLanguage,
  seatedNickOf?: (player: number) => string | undefined,
): (player: number) => string | undefined {
  const authored = playerNameMap(script, lang);
  const lobby = messages().mainMenu.lobby;
  const slotName = (player: number): string =>
    authored(player) ?? formatMessage(lobby.playerSlotLabel, { n: seatNumber(player) });
  const leveled = new Map<number, string>();
  for (const [player, level] of computerLevelsOf(session)) {
    leveled.set(player, withComputerLevel(slotName(player), level));
  }
  return (player) => {
    const nick = seatedNickOf?.(player);
    if (nick !== undefined) return withSeatNick(nick, slotName(player));
    return leveled.get(player) ?? authored(player);
  };
}
