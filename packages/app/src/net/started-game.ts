import { kept } from '@open-northland/client-shell/api/kept';

/** How long a game is kept after the player came into it. A design value, longer than any relay keeps a room for
 *  its players. */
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

const stored = kept(
  () => window.localStorage,
  'open-northland.started-games',
  (raw): readonly KeptGame[] =>
    Array.isArray(raw) ? raw.flatMap((game) => keptGame(Object(game)) ?? []) : [],
);

function keptGame({ relay, account, token, at }: Record<string, unknown>): KeptGame | null {
  return typeof relay === 'string' &&
    (account === null || typeof account === 'string') &&
    typeof token === 'string' &&
    typeof at === 'number'
    ? { relay, account, token, at }
    : null;
}

/** Keeps where the game is for a player who comes back without this page: after a crash or a restart, nothing
 *  else tells which relay holds their seat, and by which token. */
export function keepStartedGame({ relay, account, token }: StartedGame): void {
  stored.write([
    { relay, account, token, at: Date.now() },
    ...keptGames().filter((game) => game.token !== token),
  ]);
}

/** The game the seat of `token` was in is left or over. */
export function forgetStartedGame(token: string): void {
  const games = keptGames();
  if (games.some((game) => game.token === token)) stored.write(games.filter((game) => game.token !== token));
}

/** The games in which this browser may have a seat of `account`, the last one first. */
export function startedGames(account: string | null): readonly StartedGame[] {
  return keptGames().filter((game) => game.account === account);
}

function keptGames(): readonly KeptGame[] {
  const now = Date.now();
  return (stored.read() ?? []).filter(({ at }) => Math.abs(now - at) < KEPT_MS);
}
