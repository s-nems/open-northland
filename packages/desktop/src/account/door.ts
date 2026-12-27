import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LOOPBACK_ADDRESS } from '../editor-agent/http.js';

/** The browser of a player who comes back from another service's sign-in. */
export interface Arrival {
  /** The one-time code the server sent the browser here with; null when it says there is none. */
  readonly code: string | null;
  /** Names the sign-in, as the address of the service's page did. */
  readonly state: string | null;
  /** Answers the browser, which waits until then. */
  show(page: string): void;
}

/** A port of this machine the browser brings its code to. */
export interface LoopbackDoor {
  readonly port: number;
  /** The next browser at the door; null once it is closed. */
  next(): Promise<Arrival | null>;
  close(): void;
}

const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const MAX_CONNECTIONS = 8;
/** For the last page to reach the browser. */
const CLOSE_GRACE_MS = 1000;
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  // The address of the page holds the code.
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  connection: 'close',
} as const;

/** Listens on a free loopback port. Any page of the player's browser can knock too, so an arrival proves
 *  nothing until the server knows its code. */
export async function openDoor(): Promise<LoopbackDoor> {
  const arrived: Arrival[] = [];
  let waiting: ((arrival: Arrival | null) => void) | null = null;
  let closed = false;
  const arrive = (brought: Pick<Arrival, 'code' | 'state'>, response: ServerResponse): void => {
    const show = (page: string) => response.writeHead(HTTP_OK, PAGE_HEADERS).end(page);
    const arrival: Arrival = { ...brought, show };
    if (waiting === null) arrived.push(arrival);
    else waiting(arrival);
    waiting = null;
  };
  const server = createServer((request, response) => {
    const [path, query] = (request.url ?? '').split('?', 2);
    const came = new URLSearchParams(query);
    const code = came.get('code');
    const back = request.method === 'GET' && path === '/' && (code !== null || came.has('error'));
    if (back) arrive({ code, state: came.get('state') }, response);
    else response.writeHead(HTTP_NOT_FOUND, { connection: 'close' }).end();
  });
  server.maxConnections = MAX_CONNECTIONS;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_ADDRESS, resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    next() {
      const first = arrived.shift();
      if (first !== undefined || closed) return Promise.resolve(first ?? null);
      return new Promise((resolve) => {
        waiting = resolve;
      });
    },
    close() {
      if (closed) return;
      closed = true;
      waiting?.(null);
      waiting = null;
      server.close();
      setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS).unref();
    },
  };
}
