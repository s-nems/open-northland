const KEY = 'open-northland.started-games';
/** How long a game is kept after its room was last heard of. A design value, longer than any room waits for its
 *  players: a relay drops one nobody is connected to after ten minutes, and a game others play on is over by then. */
const KEPT_MS = 24 * 60 * 60 * 1000;

/** A game under way on an official relay that holds a seat of this browser. */
export interface StartedGame {
  readonly relay: string;
  /** What the relay knows the seat's owner by: another account of this browser has another. */
  readonly token: string;
}

interface KeptGame extends StartedGame {
  /** When the room was last heard of, in Unix epoch milliseconds. */
  readonly at: number;
}

/** Keeps where the game is for a player who comes back without this page: after a crash or a restart, nothing
 *  else tells which relay holds their seat. Told again, it lasts from then. */
export function keepStartedGame({ relay, token }: StartedGame): void {
  write([{ relay, token, at: Date.now() }, ...keptGames().filter((game) => game.token !== token)]);
}

/** The game is left or over. */
export function forgetStartedGame({ token }: StartedGame): void {
  const kept = keptGames();
  if (kept.some((game) => game.token === token)) write(kept.filter((game) => game.token !== token));
}

/** The games any player of this browser may have a seat in, the one heard of last first. */
export function startedGames(): readonly StartedGame[] {
  return keptGames().map(({ relay, token }) => ({ relay, token }));
}

function keptGames(): readonly KeptGame[] {
  const now = Date.now();
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(kept)) return [];
    return kept.filter(isKeptGame).filter(({ at }) => Math.abs(now - at) < KEPT_MS);
  } catch {
    return [];
  }
}

function isKeptGame(value: unknown): value is KeptGame {
  if (typeof value !== 'object' || value === null) return false;
  const { relay, token, at } = value as Partial<Record<keyof KeptGame, unknown>>;
  return typeof relay === 'string' && typeof token === 'string' && typeof at === 'number';
}

function write(games: readonly KeptGame[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(games));
  } catch {
    // Without storage the token of the seat is gone as well.
  }
}
