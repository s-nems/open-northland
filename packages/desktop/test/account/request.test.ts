import { expect, it } from 'vitest';
import { parseServerRequest } from '../../src/account/request.js';

it('takes requests to the parts of the server that know who asks, and nothing else', () => {
  const taken = [
    { method: 'GET', path: '/v1/auth/me' },
    { method: 'DELETE', path: '/v1/auth/sessions/0ab9' },
    { method: 'GET', path: '/v1/ranked/ladder?season=2&q=%C5%82%2B' },
    { method: 'POST', path: '/v1/auth/login', body: { login: 'Ogar', password: 'x' } },
  ];
  for (const request of taken) expect(parseServerRequest(request)).toEqual(request);
  const refused = [
    null,
    { method: 'PUT', path: '/v1/auth/me' },
    { method: 'GET', path: '/v1/reports' },
    { method: 'GET', path: '/v1/auth/../reports' },
    { method: 'GET', path: '//evil.example/v1/auth/me' },
    { method: 'GET', path: '@evil.example/v1/auth/me' },
    { method: 'POST', path: '/v1/auth/login', body: 'text' },
    { method: 'POST', path: '/v1/auth/login', body: { login: 'x'.repeat(20_000) } },
  ];
  for (const request of refused) expect(parseServerRequest(request)).toBeNull();
});
