const KEY = 'open-northland.multiplayer';

/** Where the player stood on the multiplayer screen. */
export interface OnlinePlace {
  readonly relay: string;
  readonly inRoom: boolean;
  /** The relay knows the player by their account, not by the nick they typed. */
  readonly byAccount: boolean;
  /** The relay is an official one, whose lobby is on the others too. */
  readonly official: boolean;
}

/** Keeps `place` for a reload of this page; null once the player is on no server any more. */
export function keepOnlinePlace(place: OnlinePlace | null): void {
  try {
    if (place === null) window.sessionStorage.removeItem(KEY);
    else window.sessionStorage.setItem(KEY, JSON.stringify(place));
  } catch {
    // Without storage a reload starts from the main menu.
  }
}

/** Where a reload interrupted the player. Null on any other way to the page: a copied tab holds the same
 *  place, and going there would throw the first tab off the server. */
export function reloadedPlace(): OnlinePlace | null {
  const [entry] = performance.getEntriesByType('navigation');
  if (entry === undefined || !('type' in entry) || entry.type !== 'reload') return null;
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null');
    if (typeof kept !== 'object' || kept === null || !('relay' in kept) || typeof kept.relay !== 'string')
      return null;
    return {
      relay: kept.relay,
      inRoom: 'inRoom' in kept && kept.inRoom === true,
      byAccount: 'byAccount' in kept && kept.byAccount === true,
      official: 'official' in kept && kept.official === true,
    };
  } catch {
    return null;
  }
}
