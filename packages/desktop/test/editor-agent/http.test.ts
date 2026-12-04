import { request } from 'node:http';
import { connect, Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LOOPBACK_ADDRESS,
  listenMcp,
  MAX_BODY_BYTES,
  MCP_PATH,
  type McpHttpServer,
  PortsTakenError,
} from '../../src/editor-agent/http.js';
import type { McpRequest } from '../../src/editor-agent/rpc.js';

interface Reply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}

interface Sent {
  readonly method?: string;
  readonly path?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Written in one piece with its length, or chunk by chunk without one. */
  readonly body?: string | readonly string[];
}

const servers: McpHttpServer[] = [];
/** Long enough for a request to reach its handler. */
const ARRIVAL_MS = 50;
/** A request timeout short enough for a test to outlast. */
const SHORT_REQUEST_MS = 200;

afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) await server.close();
});

/** A port no test listens on, which the mocked `listen` below fails with an error code. */
const REFUSED_PORT = 1;

/** Makes a listen on {@link REFUSED_PORT} fail with `code`, as the system would; other ports listen. */
function refuseListenWith(code: string): void {
  const listen = Server.prototype.listen;
  vi.spyOn(Server.prototype, 'listen').mockImplementation(function (this: Server, ...args: unknown[]) {
    if (args[0] !== REFUSED_PORT) return Reflect.apply(listen, this, args) as Server;
    process.nextTick(() => this.emit('error', Object.assign(new Error(code), { code })));
    return this;
  });
}

/** A server on a port the system picks, whose handler echoes the body and the version header. */
async function echoServer(seen: McpRequest[] = []): Promise<McpHttpServer> {
  const server = await listenMcp(
    async (sent) => {
      seen.push(sent);
      if (sent.body === '{"note":true}') return { status: 202, body: null };
      return { status: 200, body: { body: sent.body, version: sent.header('mcp-protocol-version') ?? null } };
    },
    [0],
  );
  servers.push(server);
  return server;
}

function send(port: number, { method = 'POST', path = MCP_PATH, headers = {}, body }: Sent): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const chunked = Array.isArray(body);
    const call = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          'content-type': 'application/json',
          ...(typeof body === 'string' ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    call.on('error', reject);
    if (chunked) for (const chunk of body) call.write(chunk);
    else if (typeof body === 'string') call.write(body);
    call.end();
  });
}

/** A raw connection to the server, once it is open. */
const opened = (port: number): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = connect(port, LOOPBACK_ADDRESS, () => resolve(socket));
    socket.on('error', reject);
  });

const corsFree = (reply: Reply): boolean =>
  Object.keys(reply.headers).every((name) => !name.startsWith('access-control-'));

describe('the editor agent HTTP server', () => {
  it('answers a POST on the loopback address with plain JSON and passes the headers on', async () => {
    const server = await echoServer();
    const reply = await send(server.port, {
      body: '{"a":1}',
      headers: { 'mcp-protocol-version': '2025-11-25' },
    });
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toBe('application/json');
    expect(JSON.parse(reply.body)).toEqual({ body: '{"a":1}', version: '2025-11-25' });
    const charset = await send(server.port, {
      body: '{}',
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
    expect(charset.status).toBe(200);
    const accepted = await send(server.port, { body: '{"note":true}' });
    expect([accepted.status, accepted.body, accepted.headers['content-type']]).toEqual([202, '', undefined]);
  });

  it('refuses any Origin, null included, and a Sec-Fetch-Site naming a page with 403 before reading', async () => {
    const seen: McpRequest[] = [];
    const server = await echoServer(seen);
    for (const headers of [
      { origin: 'https://example.com' },
      { origin: `http://127.0.0.1:${server.port}` },
      { origin: 'null' },
      { 'sec-fetch-site': 'same-origin' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'None' },
      { 'sec-fetch-site': 'none', origin: 'null' },
    ]) {
      const reply = await send(server.port, { body: '{}', headers });
      expect(reply.status).toBe(403);
      expect(corsFree(reply)).toBe(true);
    }
    expect(seen).toEqual([]);
  });

  it('serves a Sec-Fetch-Site of none without Origin, as a user-initiated request of a client program', async () => {
    const server = await echoServer();
    const reply = await send(server.port, { body: '{}', headers: { 'sec-fetch-site': 'none' } });
    expect(reply.status).toBe(200);
  });

  it('drops a connection past the cap and cuts a request still arriving after its timeout', async () => {
    const limits = { connections: 2, requestMs: SHORT_REQUEST_MS };
    const server = await listenMcp(async () => ({ status: 202, body: null }), [0], limits);
    servers.push(server);
    const held = await Promise.all(Array.from({ length: limits.connections }, () => opened(server.port)));
    await expect(send(server.port, { body: '{}' })).rejects.toThrow();
    for (const socket of held) socket.destroy();
    await new Promise((resolve) => setTimeout(resolve, ARRIVAL_MS));
    expect((await send(server.port, { body: '{}' })).status).toBe(202);

    const stalled = await opened(server.port);
    stalled.write(`POST ${MCP_PATH} HTTP/1.1\r\nHost: ${LOOPBACK_ADDRESS}:${server.port}\r\n`);
    const cut = await new Promise<string>((resolve) => {
      let said = '';
      stalled.on('data', (chunk: Buffer) => {
        said += chunk.toString('utf8');
      });
      stalled.on('close', () => resolve(said));
    });
    expect(cut).toMatch(/^HTTP\/1\.1 408/);
  });

  it('answers a call that waits on the page longer than the request timeout', async () => {
    const server = await listenMcp(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, SHORT_REQUEST_MS * 3));
        return { status: 200, body: { done: true } };
      },
      [0],
      { connections: 2, requestMs: SHORT_REQUEST_MS },
    );
    servers.push(server);
    expect((await send(server.port, { body: '{}' })).body).toBe('{"done":true}');
  });

  it('refuses a Host other than the loopback names at its port with 403', async () => {
    const server = await echoServer();
    for (const host of [
      'evil.example',
      `evil.example:${server.port}`,
      '127.0.0.1',
      `127.0.0.1:${server.port + 1}`,
    ])
      expect((await send(server.port, { body: '{}', headers: { host } })).status).toBe(403);
    for (const host of [`localhost:${server.port}`, `LOCALHOST:${server.port}`])
      expect((await send(server.port, { body: '{}', headers: { host } })).status).toBe(200);
  });

  it('refuses other methods with 405 and no CORS headers, other paths with 404', async () => {
    const server = await echoServer();
    for (const method of ['GET', 'DELETE', 'OPTIONS', 'PUT']) {
      const reply = await send(server.port, { method });
      expect(reply.status).toBe(405);
      expect(reply.headers.allow).toBe('POST');
      expect(corsFree(reply)).toBe(true);
    }
    expect((await send(server.port, { path: '/', body: '{}' })).status).toBe(404);
    expect((await send(server.port, { path: '/mcp/x', body: '{}' })).status).toBe(404);
  });

  it('refuses a body that is not application/json with 415', async () => {
    const server = await echoServer();
    for (const type of [
      'text/plain',
      'application/x-www-form-urlencoded',
      'multipart/form-data; boundary=x',
    ]) {
      const reply = await send(server.port, { body: '{}', headers: { 'content-type': type } });
      expect(reply.status).toBe(415);
    }
  });

  it('refuses a body over the cap with 413, declared or streamed, and keeps serving', async () => {
    const seen: McpRequest[] = [];
    const server = await echoServer(seen);
    const over = 'x'.repeat(MAX_BODY_BYTES + 1);
    expect((await send(server.port, { body: over })).status).toBe(413);
    const halves = [over.slice(0, MAX_BODY_BYTES / 2), over.slice(MAX_BODY_BYTES / 2)];
    expect((await send(server.port, { body: halves })).status).toBe(413);
    expect(seen).toEqual([]);
    const within = 'y'.repeat(MAX_BODY_BYTES);
    const reply = await send(server.port, { body: within });
    expect(reply.status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it('listens on the next port while one is taken, and frees its port on close', async () => {
    const first = await echoServer();
    const second = await listenMcp(
      async () => ({ status: 202, body: null }),
      [first.port, first.port + 1, 0],
    );
    servers.push(second);
    expect(second.port).not.toBe(first.port);
    await first.close();
    servers.splice(servers.indexOf(first), 1);
    const again = await listenMcp(async () => ({ status: 202, body: null }), [first.port]);
    servers.push(again);
    expect(again.port).toBe(first.port);
    await expect(listenMcp(async () => ({ status: 202, body: null }), [again.port])).rejects.toThrow();
  });

  it('passes over a port the system refuses, as Windows does one in an excluded range', async () => {
    refuseListenWith('EACCES');
    const server = await listenMcp(async () => ({ status: 202, body: null }), [REFUSED_PORT, 0]);
    servers.push(server);
    expect(server.port).not.toBe(REFUSED_PORT);
    await expect(listenMcp(async () => ({ status: 202, body: null }), [REFUSED_PORT])).rejects.toBeInstanceOf(
      PortsTakenError,
    );
  });

  it('fails at once on a listen error that no other port would avoid', async () => {
    refuseListenWith('EINVAL');
    const failing = listenMcp(async () => ({ status: 202, body: null }), [REFUSED_PORT, 0]);
    await expect(failing).rejects.toMatchObject({ code: 'EINVAL' });
  });

  it('lets an answer under way go out before closing, and refuses a port it cannot take with PortsTakenError', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = await listenMcp(async () => {
      await held;
      return { status: 200, body: { done: true } };
    }, [0]);
    await expect(listenMcp(async () => ({ status: 202, body: null }), [slow.port])).rejects.toBeInstanceOf(
      PortsTakenError,
    );
    const reply = send(slow.port, { body: '{}' });
    await new Promise((resolve) => setTimeout(resolve, ARRIVAL_MS));
    const closed = slow.close();
    release();
    expect((await reply).body).toBe('{"done":true}');
    await closed;
  });
});
