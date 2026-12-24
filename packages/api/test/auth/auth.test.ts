import { AuthFeatures } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AuthServer, bearer, PASSWORD, startAuthServer } from '../support/auth-fixture.js';

describe('a server whose accounts are switched off', () => {
  let server: AuthServer;
  /** An account and a session from before. */
  let id: string;
  let session: Record<string, string>;
  beforeEach(async () => {
    server = await startAuthServer({ enabled: false });
    const passwordHash = await server.auth.hash(PASSWORD);
    const account = server.auth.accounts.create({ name: 'Ann', terms: 1, passwordHash, recoveryHash: null });
    id = account?.id ?? expect.fail('no account');
    session = bearer(server.auth.sessions.start(id, 'token'));
  });
  afterEach(() => server.close());

  it('says so to a game that asks what it offers', async () => {
    const { status, body } = await server.call('GET', '/v1/auth/features');
    expect(status).toBe(200);
    expect(AuthFeatures.parse(body).accounts).toBe(false);
  });

  it('lets nobody in, and nobody who was in before', async () => {
    const typed = { name: 'Ann', password: PASSWORD, transport: 'token' };
    const calls = [
      ['POST', '/v1/auth/register', { ...typed, name: 'Bea', terms: 1 }],
      ['POST', '/v1/auth/login', typed],
      ['POST', '/v1/auth/recover', { ...typed, code: 'AAAAA-BBBBB-CCCCC-DDDDD' }],
      ['POST', '/v1/auth/oauth/google/begin', {}],
      ['POST', '/v1/auth/email/reset', { email: 'ann@example.org' }],
      ['GET', '/v1/auth/me', undefined],
      ['POST', '/v1/auth/delete', { password: PASSWORD }],
    ] as const;
    for (const [method, path, body] of calls) {
      const answer = await server.call(method, path, body, session);
      expect(answer, path).toMatchObject({ status: 404, body: { error: 'notOffered' } });
    }
    expect(server.database.all('SELECT name FROM accounts')).toEqual([{ name: 'Ann' }]);
    // Kept for the day the accounts are back.
    expect(server.auth.sessions.list(id)).toHaveLength(1);
  });
});
