import { AccountError, OAuthAttemptAnswer, OAuthBegunAnswer } from '@open-northland/data';
import type { ApiReply } from './api-request.js';
import type { DesktopAccount } from './desktop-account.js';

/** A sign-in through another service that comes back to a port of this machine: of the desktop shell, or of a page
 *  that stands there itself. Any web page can knock, so a browser counts only with the `state` of this very sign-in,
 *  and then only the server's answer to its code. */

/** A browser back from the service. */
export interface Landing {
  /** The one-time code the server sent it with; null when it says there is none. */
  readonly code: string | null;
  /** Names the sign-in, as the address of the service's page did. */
  readonly state: string;
}

/** Takes in a browser that came back; `answer` hears what the server said of its code. False for one that nobody
 *  waits for. */
export type TakeIn = (landing: Landing, answer?: (reply: ApiReply | null) => void) => boolean;

export interface PortSignInSetup {
  /** Keeps the session's token to itself. */
  readonly request: DesktopAccount['request'];
  /** Listens at a port of this machine until closed. */
  readonly landings: (takeIn: TakeIn) => Promise<{ readonly port: number; close(): void }>;
  /** Shows the player the service's page. */
  readonly open: (url: string) => void | Promise<void>;
}

export type PortSignIn = Omit<DesktopAccount, 'request'>;

/** Refusals that say nothing of the attempt, which may go on. */
export const PASSING_REFUSALS: readonly string[] = ['internal', 'busy', 'rateLimited'];

/** As long as the server keeps an attempt. */
const ATTEMPT_LIFETIME_MS = 10 * 60_000;
const VERIFIER_BYTES = 32;
/** The browser brings its code once, so it is worth more than one try. */
const CODE_TRIES = 3;
const CODE_RETRY_MS = 1000;
const HTTP_OK = 200;
const HTTP_GONE = 410;
const ENDED: ApiReply = { status: HTTP_GONE, body: { error: 'attemptEnded' } };

interface Arrival {
  readonly code: string | null;
  readonly answer: ((reply: ApiReply | null) => void) | undefined;
}

/** The browsers that come back to one sign-in, one after another. */
class Arrivals {
  /** The `state` they bring; null until the server gave it. */
  own: string | null = null;
  private readonly queue: Arrival[] = [];
  private wake: ((arrival: Arrival | null) => void) | null = null;
  private over = false;

  get closed(): boolean {
    return this.over;
  }

  readonly takeIn: TakeIn = ({ code, state }, answer) => {
    if (this.over || state !== this.own) return false;
    this.queue.push({ code, answer });
    this.settle();
    return true;
  };

  /** Settles with the next one, or with null once closed. */
  next(): Promise<Arrival | null> {
    return new Promise((resolve) => {
      this.wake = resolve;
      this.settle();
    });
  }

  close(): void {
    this.over = true;
    this.settle();
  }

  private settle(): void {
    if (this.wake === null) return;
    const first = this.over ? null : this.queue.shift();
    if (first === undefined) return;
    this.wake(first);
    this.wake = null;
  }
}

/** A sign-in as only who began it can go on with it. */
interface Own {
  readonly server: string;
  readonly attempt: string;
  readonly verifier: string;
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/** A secret, and what shows the server later that a code came to who has it (PKCE). */
async function newProof(): Promise<{ readonly verifier: string; readonly challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(VERIFIER_BYTES)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/** Whether the server may still say something else of the same code. */
function isPassing(reply: ApiReply | null): boolean {
  return reply === null || PASSING_REFUSALS.includes(AccountError.safeParse(reply.body).data?.error ?? '');
}

export function createPortSignIn({ request, landings, open }: PortSignInSetup): PortSignIn {
  let current: Arrivals | null = null;
  /** The sign-in that waits for the new account's name. */
  let joining: Own | null = null;

  /** What the server says of the attempt to who brings `code`. */
  const redeem = async (
    { server, attempt, verifier }: Own,
    code: string | null,
    arrivals: Arrivals,
  ): Promise<ApiReply | null> => {
    const body = { attempt, verifier, ...(code === null ? {} : { code }) };
    for (let left = CODE_TRIES; ; left--) {
      const reply = await request(server, { method: 'POST', path: '/v1/auth/oauth/attempt', body });
      if (left === 1 || !isPassing(reply)) return reply;
      await pause(CODE_RETRY_MS);
      // Nobody is signed in after they gave up.
      if (arrivals.closed) return ENDED;
    }
  };

  return {
    async signInOutside(server, provider, linking) {
      current?.close();
      joining = null;
      const arrivals = new Arrivals();
      current = arrivals;
      const here = await landings(arrivals.takeIn);
      const limit = setTimeout(() => arrivals.close(), ATTEMPT_LIFETIME_MS);
      try {
        const { verifier, challenge } = await newProof();
        const link = linking === null ? {} : { link: true, password: linking.password };
        const reply = await request(server, {
          method: 'POST',
          path: `/v1/auth/oauth/${provider}/begin`,
          body: { transport: 'token', redirectPort: here.port, challenge, ...link },
        });
        const begun = OAuthBegunAnswer.safeParse(reply?.body);
        if (!begun.success) return reply;
        if (arrivals.closed) return ENDED;
        const { url, attempt } = begun.data;
        const own = { server, attempt, verifier };
        arrivals.own = new URL(url).searchParams.get('state');
        await open(url);
        for (;;) {
          const arrival = await arrivals.next();
          if (arrival === null) return ENDED;
          const said = await redeem(own, arrival.code, arrivals);
          arrival.answer?.(said);
          const state = OAuthAttemptAnswer.safeParse(said?.body).data?.state;
          // The code is made up: the true one is still to come.
          if (state === 'pending') continue;
          if (state === 'needsName') joining = own;
          return said;
        }
      } finally {
        clearTimeout(limit);
        arrivals.close();
        here.close();
      }
    },
    async completeOutside(name, terms) {
      if (joining === null) return ENDED;
      const { server, attempt, verifier } = joining;
      const body = { attempt, verifier, name, terms };
      const reply = await request(server, { method: 'POST', path: '/v1/auth/oauth/complete', body });
      if (reply?.status === HTTP_OK) joining = null;
      return reply;
    },
    async cancelOutside() {
      current?.close();
      joining = null;
    },
  };
}
