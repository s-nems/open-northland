import type { Landing, TakeIn } from '@open-northland/platform/port-sign-in';

/** A sign-in through another service that comes back to a page on the player's own machine. The service's window
 *  lands on the page's own address with a code, which it hands to the page that waits for it. */

const CHANNEL = 'open-northland.sign-in';
/** Below it a port is the system's, and the server sends nobody there. */
const MIN_PORT = 1024;
/** The server comes back to the first; a page opened under the second is another origin to the browser. */
const LANDING_HOST = '127.0.0.1';
const OTHER_HOST = 'localhost';
/** For a waiting page to say that it is there. */
const HEARD_WITHIN_MS = 1000;

type Said = ({ readonly kind: 'landed' } & Landing) | { readonly kind: 'heard'; readonly state: string };

function parseSaid(data: unknown): Said | null {
  if (typeof data !== 'object' || data === null || !('kind' in data) || !('state' in data)) return null;
  const { kind, state } = data;
  if (typeof state !== 'string') return null;
  if (kind === 'heard') return { kind, state };
  if (kind !== 'landed' || !('code' in data)) return null;
  const { code } = data;
  return typeof code === 'string' || code === null ? { kind, code, state } : null;
}

/** The port a sign-in can come back to when it began on `page`, or null where none can: the game has to be the
 *  first page of an address of this machine. */
export function landingPort(page: string): number | null {
  const { protocol, hostname, port } = new URL(page);
  if (protocol !== 'http:' || (hostname !== LANDING_HOST && hostname !== OTHER_HOST)) return null;
  return Number(port) >= MIN_PORT && new URL('.', page).pathname === '/' ? Number(port) : null;
}

/** What a window came back to this machine with; null for any other page. */
export function landingAt(page: string): Landing | null {
  if (landingPort(page) === null) return null;
  const { searchParams } = new URL(page);
  const state = searchParams.get('state');
  const [name, ...more] = [...searchParams.keys()].filter((key) => key !== 'state');
  if (state === null || more.length > 0) return null;
  if (name === 'code') return { code: searchParams.get(name), state };
  return name === 'error' ? { code: null, state } : null;
}

/** Where the page that waits may be, if none is at the address `page` landed on. */
export function otherLanding(page: string): string | null {
  const url = new URL(page);
  if (url.hostname !== LANDING_HOST) return null;
  url.hostname = OTHER_HOST;
  return url.href;
}

/** Gives `landing` to the page that waits for it at this address; false when none does. */
export function handOver({ code, state }: Landing, within = HEARD_WITHIN_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const end = (heard: boolean): void => {
      clearTimeout(limit);
      channel.close();
      resolve(heard);
    };
    const limit = setTimeout(() => end(false), within);
    channel.onmessage = ({ data }) => {
      const said = parseSaid(data);
      if (said?.kind === 'heard' && said.state === state) end(true);
    };
    channel.postMessage({ kind: 'landed', code, state } satisfies Said);
  });
}

/** Gives the windows that come back to this address to `takeIn`, until the call it returns. One it does not take is
 *  left to the page that began that sign-in, which may stand under the machine's other name. */
export function waitForLandings(takeIn: TakeIn): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }) => {
    const said = parseSaid(data);
    if (said?.kind !== 'landed') return;
    const { code, state } = said;
    if (takeIn({ code, state })) channel.postMessage({ kind: 'heard', state } satisfies Said);
  };
  return () => channel.close();
}
