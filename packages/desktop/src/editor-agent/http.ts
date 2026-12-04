import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { McpAnswer, McpRequest } from './rpc.js';

/** The one path the server answers. */
export const MCP_PATH = '/mcp';
/** Loopback only: nothing on the network reaches the server. */
export const LOOPBACK_ADDRESS = '127.0.0.1';
/** The largest body read; the agent's largest batches are tens of kilobytes. */
export const MAX_BODY_BYTES = 1024 * 1024;
/** The host names a local client calls the server by. */
const LOCAL_HOSTS: readonly string[] = [LOOPBACK_ADDRESS, 'localhost'];

const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_PAYLOAD_TOO_LARGE = 413;
const HTTP_UNSUPPORTED_MEDIA_TYPE = 415;
const HTTP_INTERNAL_ERROR = 500;
/** The most connections held at once; the clients of one player need a few. A connection past it is
 *  dropped as it opens. */
export const MAX_CONNECTIONS = 16;
/** How long a client may take to send a whole request, shorter than Node's 300 s. It ends once the
 *  request is read: answering may wait on the page up to the bridge's own timeout. The server looks
 *  for overdue requests once per this time, so one is cut after one to two of it. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** The limits a server holds its connections to; tests shorten them. */
export interface McpLimits {
  readonly connections: number;
  readonly requestMs: number;
}
const MCP_LIMITS: McpLimits = { connections: MAX_CONNECTIONS, requestMs: REQUEST_TIMEOUT_MS };

/** How long a closing server waits for the answers it still writes before it drops their connections. */
export const CLOSE_GRACE_MS = 1000;

/** Every port the server tried was taken or refused. */
export class PortsTakenError extends Error {
  constructor(ports: readonly number[]) {
    super(`ports ${ports.join(', ')} are all taken or refused`);
    this.name = 'PortsTakenError';
  }
}

export type McpHandler = (request: McpRequest) => Promise<McpAnswer>;

export interface McpHttpServer {
  readonly port: number;
  /** Stops listening, lets the answers under way go out and then drops every connection. */
  close(): Promise<void>;
}

/** The first value of header `name`. */
function headerOf(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The one `Sec-Fetch-Site` value let through, and only without `Origin`. Fetch Metadata gives a browser
 * page's requests `same-origin`, `same-site` or `cross-site`, and `none` only to a navigation "explicitly
 * caused by a user's interaction with the user agent", "as no specific site is actually responsible for
 * the request" (a navigation is a GET, refused anyway). A client on Chromium's network stack (Electron's
 * `net`) may send `none` on a request its own program made.
 */
const USER_INITIATED_FETCH = 'none';

/**
 * Why a request is refused before its body is read, as an HTTP status, else null. A browser page must
 * never reach the server, whatever site it is on: browsers send `Origin` (`null` from a sandboxed or
 * file page) with every POST and a `Sec-Fetch-Site` naming the page with every request a page makes,
 * and a `Host` other than the loopback names is a DNS rebinding attack. No answer carries a CORS
 * header, so a preflight fails too.
 */
function refusal(request: IncomingMessage, port: number): number | null {
  if (request.headers.origin !== undefined) return HTTP_FORBIDDEN;
  const fetchSite = request.headers['sec-fetch-site'];
  if (fetchSite !== undefined && fetchSite !== USER_INITIATED_FETCH) return HTTP_FORBIDDEN;
  const host = request.headers.host?.toLowerCase();
  if (!LOCAL_HOSTS.some((name) => host === `${name}:${port}`)) return HTTP_FORBIDDEN;
  const path = request.url?.split('?')[0];
  if (path !== MCP_PATH) return HTTP_NOT_FOUND;
  if (request.method !== 'POST') return HTTP_METHOD_NOT_ALLOWED;
  const mediaType = headerOf(request, 'content-type')?.split(';')[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') return HTTP_UNSUPPORTED_MEDIA_TYPE;
  if (Number(headerOf(request, 'content-length') ?? 0) > MAX_BODY_BYTES) return HTTP_PAYLOAD_TOO_LARGE;
  return null;
}

/** The body as text, or null as soon as it passes {@link MAX_BODY_BYTES}; the rest is read and dropped,
 *  so the refusal still reaches a client that is sending. */
function bodyOf(request: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    request.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
      else resolve(null);
    });
    request.on('end', () => resolve(bytes > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function refuse(response: ServerResponse, status: number): void {
  response.writeHead(status, status === HTTP_METHOD_NOT_ALLOWED ? { Allow: 'POST' } : {});
  response.end();
}

// Never logs a request: its arguments, the answers and the headers stay between the client and the page.
async function serveRequest(
  handle: McpHandler,
  port: number,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const refused = refusal(request, port);
  if (refused !== null) {
    refuse(response, refused);
    return;
  }
  const body = await bodyOf(request);
  if (body === null) {
    refuse(response, HTTP_PAYLOAD_TOO_LARGE);
    return;
  }
  // A client that closes its connection before the answer cancels the call.
  const gone = new AbortController();
  response.on('close', () => {
    if (!response.writableFinished) gone.abort();
  });
  const answer = await handle({ body, header: (name) => headerOf(request, name), signal: gone.signal });
  if (answer.body === null) {
    response.writeHead(answer.status);
    response.end();
    return;
  }
  response.writeHead(answer.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(answer.body));
}

/** Why a port cannot be had while the next one may be: another program holds it, or the system refuses
 *  it, as Windows does a port in a range it keeps excluded (`EACCES`). */
const UNAVAILABLE_PORT_CODES: ReadonlySet<string | undefined> = new Set(['EADDRINUSE', 'EACCES']);

function listenOn(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const failed = (error: NodeJS.ErrnoException): void => {
      server.off('listening', listened);
      if (UNAVAILABLE_PORT_CODES.has(error.code)) resolve(false);
      else reject(error);
    };
    const listened = (): void => {
      server.off('error', failed);
      resolve(true);
    };
    server.once('error', failed);
    server.once('listening', listened);
    server.listen(port, LOOPBACK_ADDRESS);
  });
}

/** Serves `handle` on the loopback address at the first of `ports` that is free; 0 lets the system pick. */
export async function listenMcp(
  handle: McpHandler,
  ports: readonly number[],
  limits: McpLimits = MCP_LIMITS,
): Promise<McpHttpServer> {
  let port = 0;
  /** Requests whose answer is not written yet. */
  let answering = 0;
  let closing = false;
  const timeouts = {
    requestTimeout: limits.requestMs,
    headersTimeout: limits.requestMs,
    connectionsCheckingInterval: limits.requestMs,
  };
  const server = createServer(timeouts, (request, response) => {
    answering += 1;
    response.once('close', () => {
      answering -= 1;
      if (closing && answering === 0) server.closeAllConnections();
    });
    serveRequest(handle, port, request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else refuse(response, HTTP_INTERNAL_ERROR);
    });
  });
  server.maxConnections = limits.connections;
  for (const tried of ports) {
    if (!(await listenOn(server, tried))) continue;
    port = (server.address() as AddressInfo).port;
    return {
      port,
      close: () =>
        new Promise((resolve) => {
          closing = true;
          const force = setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS);
          server.close(() => {
            clearTimeout(force);
            resolve();
          });
          if (answering === 0) server.closeAllConnections();
          else server.closeIdleConnections();
        }),
    };
  }
  throw new PortsTakenError(ports);
}
