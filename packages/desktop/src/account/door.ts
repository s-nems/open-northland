import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Landing } from '@open-northland/platform/port-sign-in';
import { LOOPBACK_ADDRESS } from '../editor-agent/http.js';

/** A port of this machine the browser brings its code to. */
export interface LoopbackDoor {
  readonly port: number;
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

/** Listens on a free loopback port. `arrive` gets every browser that comes back from a sign-in, and `show` answers it
 *  with a page, for which it waits. */
export async function openDoor(
  arrive: (landing: Landing, show: (page: string) => void) => void,
): Promise<LoopbackDoor> {
  const server = createServer((request, response) => {
    const [path, query] = (request.url ?? '').split('?', 2);
    const came = new URLSearchParams(query);
    const code = came.get('code');
    const state = came.get('state');
    const back = request.method === 'GET' && path === '/' && (code !== null || came.has('error'));
    if (!back || state === null) response.writeHead(HTTP_NOT_FOUND, { connection: 'close' }).end();
    else arrive({ code, state }, (page) => response.writeHead(HTTP_OK, PAGE_HEADERS).end(page));
  });
  server.maxConnections = MAX_CONNECTIONS;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_ADDRESS, resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    close() {
      server.close();
      setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS).unref();
    },
  };
}
