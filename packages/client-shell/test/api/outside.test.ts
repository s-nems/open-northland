import { createHash } from 'node:crypto';
import type { ApiReply, ApiRequest } from '@open-northland/platform/api-request';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../src/api/client.js';
import { type LandingDoorEnv, landingDoor } from '../../src/api/outside.js';
import type { Landing } from '../../src/api/sign-in-landing.js';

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
const refused = (error: string): ApiReply => ({ status: 400, body: { error } });
const PENDING: ApiReply = { status: 200, body: { state: 'pending' } };
const DONE: ApiReply = { status: 200, body: { state: 'done', account: ACCOUNT } };

/** A door of a page at `PORT`, over a server that answers what a window brought by `redeem`. */
function door(redeem: (code: string | undefined) => ApiReply, window: 'opened' | 'blocked' = 'opened') {
  const asked: ApiRequest[] = [];
  const send = async (request: ApiRequest): Promise<ApiReply> => {
    asked.push(request);
    const body = Object(request.body) as { readonly code?: string };
    if (request.path.endsWith('/begin'))
      return { status: 200, body: { url: URL_THERE, attempt: 'attempt-1' } };
    if (request.path.endsWith('/complete')) return { status: 200, body: { account: ACCOUNT } };
    return redeem(body.code);
  };
  const shown = { go: vi.fn(), close: vi.fn() };
  const queue: Landing[] = [];
  let closed = false;
  let waiting: ((landing: Landing | null) => void) | null = null;
  const close = vi.fn(() => {
    closed = true;
    waiting?.(null);
  });
  const landings = vi.fn<LandingDoorEnv['landings']>(() => ({
    next: () =>
      new Promise((resolve) => {
        const first = queue.shift();
        if (first !== undefined || closed) resolve(first ?? null);
        else waiting = resolve;
      }),
    close,
  }));
  const env: LandingDoorEnv = {
    open: () => (window === 'opened' ? shown : null),
    landings,
    pause: async () => undefined,
  };
  const client = new ApiClient({ send, read: send, transport: async () => 'token' });
  const land = (code: string | null): void => {
    const resolve = waiting;
    waiting = null;
    const landing = { code, state: 'own' };
    if (resolve === null) queue.push(landing);
    else resolve(landing);
  };
  const blocked = vi.fn();
  const signIn = landingDoor(client, PORT, env)('google', { blocked });
  const bodies = (path: string): unknown[] =>
    asked.filter((one) => one.path.endsWith(path)).map(({ body }) => body);
  return { signIn, land, shown, blocked, landings, close, bodies };
}

describe('a sign-in that comes back to the machine of the page', () => {
  afterEach(() => vi.useRealTimers());

  it('sends the player there with a proof only this page can finish', async () => {
    const { signIn, land, shown, bodies, landings, close } = door(() => DONE);
    await vi.waitFor(() => expect(shown.go).toHaveBeenCalledExactlyOnceWith(URL_THERE));
    expect(landings).toHaveBeenCalledExactlyOnceWith('own');
    land('the-code');
    await expect(signIn.returned).resolves.toEqual({ ok: true, value: { state: 'done', account: ACCOUNT } });
    const [begun] = bodies('/begin') as { readonly challenge: string }[];
    const [redeemed] = bodies('/attempt') as { readonly verifier: string }[];
    expect(begun).toEqual({ transport: 'token', redirectPort: PORT, challenge: expect.any(String) });
    expect(redeemed).toEqual({ attempt: 'attempt-1', verifier: expect.any(String), code: 'the-code' });
    expect(
      createHash('sha256')
        .update(redeemed?.verifier ?? '')
        .digest('base64url'),
    ).toBe(begun?.challenge);
    expect([shown.close, close].every((end) => end.mock.calls.length > 0)).toBe(true);
  });

  it('waits on past a code nobody gave out, and hears when its own came back without a code', async () => {
    let gaveUp = false;
    const { signIn, land, bodies } = door(() => (gaveUp ? refused('signInCancelled') : PENDING));
    land('made-up');
    land(null);
    await vi.waitFor(() => expect(bodies('/attempt')).toHaveLength(2));
    gaveUp = true;
    land(null);
    await expect(signIn.returned).resolves.toEqual({ ok: false, error: { error: 'signInCancelled' } });
  });

  it('asks again with a code whose answer was lost', async () => {
    const answers = [refused('busy'), DONE];
    const { signIn, land, bodies } = door(() => answers.shift() ?? refused('internal'));
    land('the-code');
    await expect(signIn.returned).resolves.toMatchObject({ ok: true });
    expect(bodies('/attempt')).toHaveLength(2);
  });

  it('ends for a player who cancels, and once the server forgot the attempt', async () => {
    const cancelled = door(() => PENDING);
    cancelled.signIn.cancel();
    const ended = { ok: false, error: { error: 'attemptEnded' } };
    await expect(cancelled.signIn.returned).resolves.toEqual(ended);
    expect(cancelled.shown.go).not.toHaveBeenCalled();
    expect(cancelled.shown.close).toHaveBeenCalled();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const left = door(() => PENDING);
    await vi.waitFor(() => expect(left.shown.go).toHaveBeenCalled());
    vi.advanceTimersByTime(10 * 60_000);
    await expect(left.signIn.returned).resolves.toEqual(ended);
  });

  it('gives the address to a player whose browser opened no window, and makes the account they name', async () => {
    const { signIn, land, blocked, bodies } = door(
      () => ({ status: 200, body: { state: 'needsName' } }),
      'blocked',
    );
    await vi.waitFor(() => expect(blocked).toHaveBeenCalledExactlyOnceWith(URL_THERE));
    land('the-code');
    await expect(signIn.returned).resolves.toEqual({ ok: true, value: { state: 'needsName' } });
    await expect(signIn.complete('Ogar', 1)).resolves.toMatchObject({ ok: true });
    expect(bodies('/complete')).toEqual([
      { attempt: 'attempt-1', verifier: expect.any(String), name: 'Ogar', terms: 1 },
    ]);
  });
});
