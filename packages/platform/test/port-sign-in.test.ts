import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiReply, ApiRequest } from '../src/api-request.js';
import { createPortSignIn, type TakeIn } from '../src/port-sign-in.js';

const SERVER = 'https://api.example.org';
const PORT = 5173;
const URL_THERE = 'https://service.example/authorize?client_id=c&state=own';
const PENDING: ApiReply = { status: 200, body: { state: 'pending' } };
const NEEDS_NAME: ApiReply = { status: 200, body: { state: 'needsName' } };
const DONE: ApiReply = {
  status: 200,
  body: {
    state: 'done',
    account: {
      id: '0123456789abcdef',
      name: 'Ogar',
      createdAt: '2026-01-01T00:00:00.000Z',
      email: null,
      nextEmail: null,
      logins: ['google'],
    },
  },
};
const ENDED: ApiReply = { status: 410, body: { error: 'attemptEnded' } };
const CANCELLED: ApiReply = { status: 403, body: { error: 'signInCancelled' } };
const BUSY: ApiReply = { status: 503, body: { error: 'busy', retryAfterSeconds: 1 } };
const LIMITED: ApiReply = { status: 429, body: { error: 'rateLimited', retryAfterSeconds: 1 } };
const INTERNAL: ApiReply = { status: 500, body: { error: 'internal' } };

/** A sign-in at `PORT` over a server that answers what a browser brought by `redeem`. */
function signIn(redeem: (code: string | undefined) => ApiReply | null, begun: ApiReply | null = null) {
  const asked: ApiRequest[] = [];
  const doors: { readonly takeIn: TakeIn; readonly close: () => void }[] = [];
  const open = vi.fn<(url: string) => void>();
  const port = createPortSignIn({
    async request(server, request) {
      expect(server).toBe(SERVER);
      asked.push(request);
      if (request.path === '/v1/auth/oauth/google/begin')
        return begun ?? { status: 200, body: { url: URL_THERE, attempt: 'attempt-1' } };
      if (request.path === '/v1/auth/oauth/complete') return { status: 200 };
      return redeem((request.body as { readonly code?: string }).code);
    },
    async landings(takeIn) {
      const close = vi.fn();
      doors.push({ takeIn, close });
      return { port: PORT, close };
    },
    open,
  });
  const bodies = (step: string) =>
    asked.filter(({ path }) => path.endsWith(step)).map(({ body }) => body as Record<string, unknown>);
  const begin = async (linking: { readonly password?: string } | null = null) => {
    const returned = port.signInOutside(SERVER, 'google', linking);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(doors.length));
    return { returned };
  };
  const land = (code: string | null, answer?: Parameters<TakeIn>[1], state = 'own') =>
    doors.at(-1)?.takeIn({ code, state }, answer);
  return { port, begin, land, open, bodies, doors };
}

describe('a sign-in that comes back to a port of this machine', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  it('sends the player to the service with a proof only who began can finish', async () => {
    const { begin, land, open, bodies, doors } = signIn(() => DONE);
    const { returned } = await begin();
    expect(open).toHaveBeenCalledExactlyOnceWith(URL_THERE);
    const answer = vi.fn();
    expect(land('the-code', answer)).toBe(true);
    await expect(returned).resolves.toEqual(DONE);
    expect(answer).toHaveBeenCalledExactlyOnceWith(DONE);
    const [begun] = bodies('/begin');
    const [redeemed] = bodies('/attempt');
    expect(begun).toEqual({ transport: 'token', redirectPort: PORT, challenge: expect.any(String) });
    expect(redeemed).toEqual({ attempt: 'attempt-1', verifier: expect.any(String), code: 'the-code' });
    const verifier = String(redeemed?.verifier);
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(begun?.challenge);
    expect(doors[0]?.close).toHaveBeenCalledOnce();
    expect(land('the-code')).toBe(false);
  });

  it('adds the login to the account signed in when asked to', async () => {
    const { begin, bodies, port } = signIn(() => DONE);
    await begin({ password: 'ox and cart' });
    expect(bodies('/begin')).toMatchObject([{ link: true, password: 'ox and cart' }]);
    await port.cancelOutside();
  });

  it('takes no browser in but those of this very sign-in, and asks the server nothing for others', async () => {
    const { begin, land, bodies } = signIn(() => DONE);
    const { returned } = await begin();
    expect(land('the-code', undefined, 'another')).toBe(false);
    expect(land(null, undefined, 'another')).toBe(false);
    expect(land('the-code', undefined, '')).toBe(false);
    expect(bodies('/attempt')).toEqual([]);
    land('the-code');
    await expect(returned).resolves.toEqual(DONE);
  });

  it('waits on past a code nobody gave out, and hears when its own came back without one', async () => {
    const { begin, land } = signIn((code) => (code === undefined ? CANCELLED : PENDING));
    const { returned } = await begin();
    const answer = vi.fn();
    land('made-up', answer);
    land(null, answer);
    await expect(returned).resolves.toEqual(CANCELLED);
    expect(answer.mock.calls).toEqual([[PENDING], [CANCELLED]]);
  });

  it('asks again with a code while the server says nothing of it, three times in all', async () => {
    for (const trouble of [null, BUSY, LIMITED, INTERNAL]) {
      const answers = [trouble, trouble, DONE];
      const helped = signIn(() => answers.shift() ?? null);
      const { returned } = await helped.begin();
      helped.land('the-code');
      await vi.advanceTimersByTimeAsync(2000);
      await expect(returned).resolves.toEqual(DONE);
      expect(helped.bodies('/attempt').map(({ code }) => code)).toEqual(Array(3).fill('the-code'));

      const lost = signIn(() => trouble);
      const { returned: given } = await lost.begin();
      lost.land('the-code');
      await vi.advanceTimersByTimeAsync(2000);
      await expect(given).resolves.toEqual(trouble);
      expect(lost.bodies('/attempt')).toHaveLength(3);
    }
  });

  it('brings a code to the server no more once the player gave up', async () => {
    const { port, begin, land, bodies } = signIn(() => BUSY);
    const { returned } = await begin();
    land('the-code');
    await vi.waitFor(() => expect(bodies('/attempt')).toHaveLength(1));
    await port.cancelOutside();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(returned).resolves.toEqual(ENDED);
    expect(bodies('/attempt')).toHaveLength(1);
  });

  it('ends when the player cancels, begins another, or once the server forgot the attempt', async () => {
    const { port, begin, doors } = signIn(() => DONE);
    const first = await begin();
    const second = await begin();
    await expect(first.returned).resolves.toEqual(ENDED);
    await port.cancelOutside();
    await expect(second.returned).resolves.toEqual(ENDED);
    const third = await begin();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await expect(third.returned).resolves.toEqual(ENDED);
    expect(doors.map(({ close }) => vi.mocked(close).mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('opens no page for a player who gave up before the server gave its address', async () => {
    const { port, open } = signIn(() => DONE);
    const returned = port.signInOutside(SERVER, 'google', null);
    await port.cancelOutside();
    await expect(returned).resolves.toEqual(ENDED);
    expect(open).not.toHaveBeenCalled();
  });

  it.each<ApiReply>([
    LIMITED,
    { status: 200, body: { url: 'javascript:alert(1)', attempt: 'attempt-1' } },
    { status: 200, body: { url: 'http://service.example/sign-in', attempt: 'attempt-1' } },
  ])('opens no page after $status $body', async (begun) => {
    const { port, open, doors } = signIn(() => DONE, begun);
    await expect(port.signInOutside(SERVER, 'google', null)).resolves.toEqual(begun);
    expect(open).not.toHaveBeenCalled();
    expect(doors[0]?.close).toHaveBeenCalledOnce();
  });

  it('makes the account of a first sign-in once, under the name given', async () => {
    const { port, begin, land, bodies } = signIn(() => NEEDS_NAME);
    await expect(port.completeOutside('Ogar', 1)).resolves.toEqual(ENDED);
    const { returned } = await begin();
    land('the-code');
    await expect(returned).resolves.toEqual(NEEDS_NAME);
    await expect(port.completeOutside('Ogar', 1)).resolves.toEqual({ status: 200 });
    await expect(port.completeOutside('Ogar', 1)).resolves.toEqual(ENDED);
    const { verifier } = bodies('/attempt')[0] ?? {};
    expect(bodies('/complete')).toEqual([{ attempt: 'attempt-1', verifier, name: 'Ogar', terms: 1 }]);
  });
});
