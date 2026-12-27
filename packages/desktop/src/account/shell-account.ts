import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { AccountError, OAuthAttemptAnswer, OAuthBegunAnswer, type SignInEnding } from '@open-northland/data';
import type {
  DesktopAccount,
  DesktopServerReply,
  DesktopServerRequest,
} from '@open-northland/platform/desktop-account';
import { readSessionToken } from '@open-northland/platform/session-token';
import { type LoopbackDoor, openDoor } from './door.js';
import type { SessionFile, ShellSession } from './session-file.js';

const REQUEST_TIMEOUT_MS = 20_000;
/** As long as the server keeps an attempt. */
const ATTEMPT_LIFETIME_MS = 10 * 60_000;
const VERIFIER_BYTES = 32;
/** The browser brings its code once, so a lost answer to it is asked for again. */
const CODE_TRIES = 3;
const CODE_RETRY_MS = 1000;
const HTTP_OK = 200;
const HTTP_GONE = 410;
const ENDED: DesktopServerReply = { status: HTTP_GONE, body: { error: 'attemptEnded' } };

export interface ShellAccountSetup {
  /** The addresses of the server this shell was set up with; the token goes nowhere else. */
  readonly servers: readonly string[];
  readonly file: SessionFile;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly openBrowser: (url: string) => Promise<void>;
  /** Brings the game's window to the front. */
  readonly showGame: () => void;
  /** The page the browser shows at the end. */
  readonly landing: (ending: SignInEnding) => string;
  readonly report: (problem: string, error: unknown) => void;
}

/** A sign-in through another service that waits for the new account's name. */
interface Joining {
  readonly server: string;
  readonly attempt: string;
  readonly verifier: string;
}

/** The account's side of the shell: requests with the token, which stays here, and sign-ins in the browser. */
export function createShellAccount(setup: ShellAccountSetup): DesktopAccount {
  /** Read from the disk at the first request, since opening it may ask the player for their keychain. */
  let session: Promise<ShellSession | null> | null = null;
  let door: LoopbackDoor | null = null;
  let joining: Joining | null = null;

  const keep = async (next: ShellSession | null): Promise<void> => {
    session = Promise.resolve(next);
    try {
      await setup.file.write(next);
    } catch (error) {
      // The player stays signed in until the game closes.
      setup.report('The session was not stored', error);
    }
  };

  const request = async (
    server: string,
    { method, path, body }: DesktopServerRequest,
  ): Promise<DesktopServerReply | null> => {
    if (!setup.servers.includes(server)) return null;
    session ??= setup.file.read();
    const held = await session;
    // Of another server, as after a change of its address: worth nothing there.
    const sent = held !== null && setup.servers.includes(held.server) ? held.token : null;
    let answered: DesktopServerReply;
    try {
      const response = await setup.fetch(server + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(sent === null ? {} : { authorization: `Bearer ${sent}` }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      answered =
        text === '' ? { status: response.status } : { status: response.status, body: JSON.parse(text) };
    } catch {
      return null;
    }
    const { reply, token } = readSessionToken(path, answered);
    if (typeof token === 'string') await keep({ server, token });
    // A late answer about an older session says nothing about the one that began since.
    else if (token === null && (await session)?.token === sent) await keep(null);
    return reply;
  };

  /** What the server says of the attempt to who brings `code`; asked again when no answer came. */
  const redeem = async (
    { server, attempt, verifier }: Joining,
    code: string | null,
  ): Promise<DesktopServerReply | null> => {
    const body = { attempt, verifier, ...(code === null ? {} : { code }) };
    for (let left = CODE_TRIES; left > 0; left--) {
      const reply = await request(server, { method: 'POST', path: '/v1/auth/oauth/attempt', body });
      if (reply !== null) return reply;
      if (left > 1) await pause(CODE_RETRY_MS);
    }
    return null;
  };

  const waitAt = async (
    here: LoopbackDoor,
    server: string,
    provider: string,
    linking: { readonly password?: string } | null,
  ): Promise<DesktopServerReply | null> => {
    const verifier = randomBytes(VERIFIER_BYTES).toString('base64url');
    const begun = await request(server, {
      method: 'POST',
      path: `/v1/auth/oauth/${provider}/begin`,
      body: {
        transport: 'token',
        redirectPort: here.port,
        challenge: createHash('sha256').update(verifier).digest('base64url'),
        ...(linking === null ? {} : { link: true, password: linking.password }),
      },
    });
    if (begun?.status !== HTTP_OK) return begun;
    if (here !== door) return ENDED;
    const { url, attempt } = OAuthBegunAnswer.parse(begun.body);
    const own = new URL(url).searchParams.get('state');
    await setup.openBrowser(url);
    for (;;) {
      const arrival = await here.next();
      if (arrival === null) return ENDED;
      // Some page knocked at the port, or an older sign-in of another run came back.
      if (arrival.state !== own) {
        arrival.show(setup.landing('failed'));
        continue;
      }
      const reply = await redeem({ server, attempt, verifier }, arrival.code);
      const state = OAuthAttemptAnswer.safeParse(reply?.body).data?.state;
      const cancelled = AccountError.safeParse(reply?.body).data?.error === 'signInCancelled';
      const over = state === 'done' || state === 'needsName';
      arrival.show(setup.landing(over ? 'done' : cancelled ? 'cancelled' : 'failed'));
      // The code is made up: the true one is still to come.
      if (state === 'pending') continue;
      if (state === 'needsName') joining = { server, attempt, verifier };
      setup.showGame();
      return reply;
    }
  };

  return {
    request,
    async signInOutside(server, provider, linking) {
      door?.close();
      joining = null;
      const here = await openDoor();
      door = here;
      const limit = setTimeout(() => here.close(), ATTEMPT_LIFETIME_MS);
      try {
        return await waitAt(here, server, provider, linking);
      } finally {
        clearTimeout(limit);
        here.close();
        if (door === here) door = null;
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
      door?.close();
      door = null;
      joining = null;
    },
  };
}
