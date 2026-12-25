import { request as httpRequest } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AuthServer, GAME, PASSWORD, startAuthServer } from '../support/auth-fixture.js';

const LOGIN = '/v1/auth/login';
const CREDENTIALS = { login: 'Snems', password: PASSWORD };

describe('the routes with credentials', () => {
  let server: AuthServer;
  beforeEach(async () => {
    server = await startAuthServer();
  });
  afterEach(() => server.close());

  /** Sends exactly these headers and bytes, which `fetch` would not. */
  const raw = (headers: Record<string, string | number>, body?: Buffer | string) =>
    new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
      const request = httpRequest(`${server.url}${LOGIN}`, { method: 'POST', headers }, (response) => {
        let text = '';
        response.on('data', (chunk) => {
          text += chunk;
        });
        response.on('end', () => {
          resolve({ status: response.statusCode, body: text });
          // One answered before its body was sent would keep a socket nobody listens to.
          request.destroy();
        });
      });
      request.on('error', reject);
      if (body === undefined) request.flushHeaders();
      else request.end(body);
    });

  it('lets the pages of the game and of this machine send credentials, and nobody else', async () => {
    const preflight = await server.call('OPTIONS', LOGIN);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(GAME);
    expect(preflight.headers.get('access-control-allow-credentials')).toBe('true');
    expect(preflight.headers.get('access-control-allow-headers')).toBe('Content-Type, Authorization');
    expect(preflight.headers.get('vary')).toBe('Origin');
    const local = await server.call('GET', '/v1/auth/features', undefined, {
      origin: 'http://localhost:5173',
    });
    expect(local.status).toBe(200);

    for (const origin of ['https://evil.example', 'https://game.example.evil.example', 'null']) {
      for (const [method, path] of [
        ['OPTIONS', LOGIN],
        ['POST', LOGIN],
        ['GET', '/v1/auth/me'],
      ] as const) {
        const refused = await server.call(method, path, undefined, { origin });
        expect(refused.status).toBe(403);
        expect(refused.body).toEqual({ error: 'originNotAllowed' });
        expect(refused.headers.get('access-control-allow-origin')).toBeNull();
      }
    }
  });

  it('refuses a write that brings a cookie but no origin', async () => {
    const json = { 'content-type': 'application/json' };
    const body = JSON.stringify(CREDENTIALS);
    expect((await raw({ ...json, cookie: 'other=1' }, body)).status).toBe(403);
    // A tool or the desktop shell sends neither.
    expect((await raw(json, body)).status).toBe(401);
  });

  it('takes only JSON of a bounded size', async () => {
    const tooLarge = 1024 * 1024;
    const answers = {
      form: await raw({ 'content-type': 'text/plain' }, JSON.stringify(CREDENTIALS)),
      packed: await raw({ 'content-type': 'application/json', 'content-encoding': 'gzip' }, 'x'),
      broken: await raw({ 'content-type': 'application/json' }, '{"name":'),
      notText: await raw({ 'content-type': 'application/json' }, Buffer.from([0x22, 0xff, 0x22])),
      incomplete: await raw({ 'content-type': 'application/json' }, '{"name":"Snems"}'),
      // Refused from its header, before any of it arrives.
      declared: await raw({ 'content-type': 'application/json', 'content-length': tooLarge }),
      chunked: await raw(
        { 'content-type': 'application/json', 'transfer-encoding': 'chunked' },
        Buffer.alloc(tooLarge, ' '),
      ),
    };
    expect(Object.fromEntries(Object.entries(answers).map(([name, { status }]) => [name, status]))).toEqual({
      form: 415,
      packed: 415,
      broken: 400,
      notText: 400,
      incomplete: 400,
      declared: 413,
      chunked: 413,
    });
    expect(answers.chunked.body).toBe('{"error":"bodyTooLarge"}');
  });

  it('counts every write of one client, malformed ones too, before it reads the body', async () => {
    const send = async (address: string): Promise<number> =>
      (await server.call('POST', LOGIN, {}, { 'x-forwarded-for': address })).status;
    let allowed = 0;
    while ((await send('203.0.113.1')) === 400) allowed += 1;
    expect(allowed).toBeGreaterThan(100);
    expect(await send('203.0.113.1')).toBe(429);
    expect(await send('203.0.113.2')).toBe(400);
  });

  it('answers unknown paths and methods itself and leaves the public reads open to everybody', async () => {
    expect(await server.call('GET', '/v1/auth/nothing')).toMatchObject({
      status: 404,
      body: { error: 'notFound' },
    });
    const wrong = await server.call('GET', LOGIN);
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('allow')).toBe('POST, OPTIONS');
    const catalog = await server.call('GET', '/v1/catalog', undefined, { origin: 'https://evil.example' });
    expect(catalog.headers.get('access-control-allow-origin')).toBe('*');
    expect(catalog.headers.get('access-control-allow-credentials')).toBeNull();
  });
});
