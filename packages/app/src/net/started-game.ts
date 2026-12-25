const KEY = 'open-northland.started-game';

/** A game under way that holds a seat of this browser. */
export interface StartedGame {
  readonly relay: string;
  /** What the relay knows the seat's owner by: another account of this browser has another. */
  readonly token: string;
}

/** Keeps where the game is for a player who comes back without this page: after a crash or a restart, nothing
 *  else tells which relay holds their seat. */
export function keepStartedGame(game: StartedGame): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ relay: game.relay, token: game.token }));
  } catch {
    // Without storage the token of the seat is gone as well.
  }
}

/** The game is left or over; another one kept since stays. */
export function forgetStartedGame(game: StartedGame): void {
  const kept = startedGame();
  if (kept?.relay !== game.relay || kept.token !== game.token) return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // A relay without the seat lets the player into its hall, as any other does.
  }
}

export function startedGame(): StartedGame | null {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (typeof kept !== 'object' || kept === null || !('relay' in kept) || !('token' in kept)) return null;
    const { relay, token } = kept;
    return typeof relay === 'string' && typeof token === 'string' ? { relay, token } : null;
  } catch {
    return null;
  }
}
