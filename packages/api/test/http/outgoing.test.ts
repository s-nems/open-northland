import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { askService } from '../../src/http/outgoing.js';

const ASK = { method: 'GET', headers: {} } as const;

describe('askService', () => {
  const servers: Server[] = [];
  const serve = async (listener: RequestListener): Promise<string> => {
    const server = createServer(listener);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  };
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });

  it('follows no redirect, receives no more than a small answer and does not wait for ever', async () => {
    let reached = false;
    const inside = await serve((_request, response) => {
      reached = true;
      response.end('{}');
    });
    const redirecting = await serve((_request, response) => {
      response.writeHead(302, { location: inside }).end();
    });
    await expect(askService(fetch, redirecting, ASK)).rejects.toThrow(/did not answer/);
    expect(reached).toBe(false);

    const endless = await serve((_request, response) => {
      const more = (): void => {
        while (!response.destroyed && response.write(Buffer.alloc(16_384, ' ')));
      };
      response.on('drain', more);
      more();
    });
    await expect(askService(fetch, endless, ASK)).rejects.toThrow(/exceeds/);

    const silent = await serve((_request, response) => {
      response.write('{');
    });
    await expect(askService(fetch, silent, ASK, 50)).rejects.toThrow(/timeout/);
  });

  it('says why a service refused, without repeating what was sent', async () => {
    const answering = (status: number, body: string) =>
      askService(async () => new Response(body, { status }), 'https://service.example/', ASK);
    const refusals = [
      [
        400,
        '{"error":"invalid_grant","error_description":"secret"}',
        'service.example answered 400 invalid_grant',
      ],
      [
        422,
        '{"name":"validation_error","message":"secret"}',
        'service.example answered 422 validation_error',
      ],
      [400, '{"error":"no such code: secret"}', 'service.example answered 400'],
      [200, '<html>', 'service.example answered no JSON object'],
    ] as const;
    for (const [status, body, message] of refusals) {
      await expect(answering(status, body)).rejects.toThrow(new Error(message));
    }
  });
});
