const KEY = 'open-northland.started-games';
/** How long a game is kept after the player came into it. A design value, longer than any room waits for its
 *  players: a relay drops one nobody is connected to after ten minutes, and a game others play on is over by then. */
const KEPT_MS = 24 * 60 * 60 * 1000;

/** A game under way on an official relay that holds a seat of this browser. */
export interface StartedGame {
  readonly relay: string;
  /** Whose seat it is; null for a player who came by a nick alone. */
  readonly account: string | null;
  /** What the relay knows the seat's owner by. */
  readonly token: string;
}

interface KeptGame extends StartedGame {
  /** When the player came into it, in Unix epoch milliseconds. */
  readonly at: number;
}

/** Keeps where the game is for a player who comes back without this page: after a crash or a restart, nothing
 *  else tells which relay holds their seat, and by which token. */
export function keepStartedGame({ relay, account, token }: StartedGame): void {
  write([{ relay, account, token, at: Date.now() }, ...keptGames().filter((game) => game.token !== token)]);
}

/** The game the seat of `token` was in is left or over. */
export function forgetStartedGame(token: string): void {
  const kept = keptGames();
  if (kept.some((game) => game.token === token)) write(kept.filter((game) => game.token !== token));
}

/** The games in which this browser may have a seat of `account`, the last one first. */
export function startedGames(account: string | null): readonly StartedGame[] {
  return keptGames().filter((game) => game.account === account);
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
  const { relay, account, token, at } = value as Partial<Record<keyof KeptGame, unknown>>;
  return (
    typeof relay === 'string' &&
    (account === null || typeof account === 'string') &&
    typeof token === 'string' &&
    typeof at === 'number'
  );
}

function write(games: readonly KeptGame[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(games));
  } catch {
    // Without storage the way back is the page that plays.
  }
}
