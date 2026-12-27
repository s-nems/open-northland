// @vitest-environment jsdom
import type { ApiReply, ApiRequest } from '@open-northland/platform/api-request';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, type ApiLink } from '../../src/api/client.js';
import { landingDoor } from '../../src/api/outside.js';
import { handOver } from '../../src/api/sign-in-landing.js';

const PORT = 5173;
const URL_THERE = 'https://service.example/authorize?state=own';
const ACCOUNT = {
  id: '0123456789abcdef',
  name: 'Ogar',
  createdAt: '2026-01-01T00:00:00.000Z',
  email: null,
  nextEmail: null,
  logins: ['google'],
};
const LANDING = { code: 'the-code', state: 'own' };

/** A door of a page at `PORT`, over a server that says `said` of every code. */
function door(said: ApiReply, window: 'opened' | 'blocked' = 'opened') {
  const asked: ApiRequest[] = [];
  const send = async (request: ApiRequest): Promise<ApiReply> => {
    asked.push(request);
    if (request.path.endsWith('/begin'))
      return { status: 200, body: { url: URL_THERE, attempt: 'attempt-1' } };
    return request.path.endsWith('/complete') ? { status: 200, body: { account: ACCOUNT } } : said;
  };
  const link: ApiLink = { send, read: send, transport: async () => 'token' };
  const shown = { go: vi.fn(), close: vi.fn() };
  const open = () => (window === 'opened' ? shown : null);
  const blocked = vi.fn();
  const signIn = landingDoor(new ApiClient(link), link, PORT, open)('google', { blocked });
  return { signIn, shown, blocked, asked };
}

describe('a sign-in that comes back to a page on the machine of the player', () => {
  it('shows the service in the window of the click and closes it at the end', async () => {
    const { signIn, shown, asked } = door({ status: 200, body: { state: 'done', account: ACCOUNT } });
    await vi.waitFor(() => expect(shown.go).toHaveBeenCalledExactlyOnceWith(URL_THERE));
    expect(asked[0]?.body).toMatchObject({ transport: 'token', redirectPort: PORT });
    await expect(handOver(LANDING)).resolves.toBe(true);
    await expect(signIn.returned).resolves.toEqual({ ok: true, value: { state: 'done', account: ACCOUNT } });
    expect(shown.close).toHaveBeenCalled();
    await expect(handOver(LANDING, 20)).resolves.toBe(false);
  });

  it('gives the address to a player whose browser opened no window, and makes the account they name', async () => {
    const { signIn, blocked } = door({ status: 200, body: { state: 'needsName' } }, 'blocked');
    await vi.waitFor(() => expect(blocked).toHaveBeenCalledExactlyOnceWith(URL_THERE));
    await handOver(LANDING);
    await expect(signIn.returned).resolves.toEqual({ ok: true, value: { state: 'needsName' } });
    await expect(signIn.complete('Ogar', 1)).resolves.toEqual({ ok: true, value: { account: ACCOUNT } });
  });

  it('ends with its window for a player who cancels', async () => {
    const { signIn, shown } = door({ status: 200, body: { state: 'pending' } });
    signIn.cancel();
    expect(shown.close).toHaveBeenCalled();
    await expect(signIn.returned).resolves.toEqual({ ok: false, error: { error: 'attemptEnded' } });
    expect(shown.go).not.toHaveBeenCalled();
  });
});
