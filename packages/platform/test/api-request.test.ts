import { expect, it, vi } from 'vitest';
import { type ApiFetch, askServer } from '../src/api-request.js';

const BASE = 'https://api.example.org';

function serverSaying(answer: () => Response) {
  const fetch = vi.fn<ApiFetch>(async () => answer());
  return { fetch, sent: () => fetch.mock.calls[0]?.[1] };
}

it('sends no cookie and no token unless told to, and follows no redirect with them', async () => {
  const plain = serverSaying(() => new Response(null, { status: 204 }));
  await expect(askServer(plain.fetch, BASE, { method: 'GET', path: '/v1/auth/me' })).resolves.toEqual({
    status: 204,
  });
  expect(plain.fetch.mock.calls[0]?.[0]).toBe('https://api.example.org/v1/auth/me');
  expect(plain.sent()).toMatchObject({ method: 'GET', headers: {}, credentials: 'omit', redirect: 'error' });

  const known = serverSaying(() => Response.json({ error: 'busy' }, { status: 503 }));
  const login = { method: 'POST', path: '/v1/auth/login', body: { login: 'Ogar' } } as const;
  await expect(askServer(known.fetch, BASE, login, { token: 'the-token' })).resolves.toEqual({
    status: 503,
    body: { error: 'busy' },
  });
  expect(known.sent()).toMatchObject({
    headers: { 'content-type': 'application/json', authorization: 'Bearer the-token' },
    body: '{"login":"Ogar"}',
    redirect: 'error',
  });
});

it('takes a page that some proxy put in the place of an answer for none', async () => {
  const { fetch } = serverSaying(() => new Response('<html>', { status: 502 }));
  await expect(askServer(fetch, BASE, { method: 'GET', path: '/v1/auth/me' })).rejects.toThrow();
});
