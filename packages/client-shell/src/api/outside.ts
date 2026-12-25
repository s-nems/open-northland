import {
  AccountError,
  type OAuthAttemptAnswer,
  OAuthAttemptAnswer as OAuthAttemptSchema,
  OAuthBegunAnswer,
  type OutsideLogin,
  type SignedInAnswer,
  SignedInAnswer as SignedInSchema,
} from '@open-northland/data';
import { fastestApi } from '@open-northland/platform/api-address';
import type { DesktopAccount } from '@open-northland/platform/desktop-account';
import type { ApiClient, ApiResult } from './client.js';
import { answered } from './desktop-link.js';
import { type Landings, landingState, waitForLandings } from './sign-in-landing.js';

/** Signing in through another service, whose page never opens inside the game. */

/** What the player came back with: an account, or a login nobody has an account with yet. */
export type OutsideReturn = Exclude<OAuthAttemptAnswer, { state: 'pending' }>;

export interface OutsideSignIn {
  /** Settles once the player came back, gave up there or waited too long. */
  readonly returned: Promise<Returned>;
  /** After `needsName`: makes the account. A refused name can be tried again. */
  complete(name: string, terms: number): Promise<ApiResult<SignedInAnswer, AccountError>>;
  /** Stops waiting. */
  cancel(): void;
}

export interface OutsideOptions {
  /** Adds the login to the account signed in, confirmed with its password when it has one. */
  readonly linking?: { readonly password?: string };
  /** The browser opened no window: the player opens `url` themselves. */
  readonly blocked: (url: string) => void;
}

/** Begins a sign-in. Call it straight from the player's click, or the browser blocks the window. */
export type OutsideDoor = (provider: OutsideLogin, options: OutsideOptions) => OutsideSignIn;

const ATTEMPT_PATH = '/v1/auth/oauth/attempt';
const COMPLETE_PATH = '/v1/auth/oauth/complete';

type Returned = ApiResult<OutsideReturn, AccountError>;
const ENDED: Returned = { ok: false, error: { error: 'attemptEnded' } };

/** What is asked of the server to begin, beside the way back. */
const linkRequest = (linking: OutsideOptions['linking']): object =>
  linking === undefined ? {} : { link: true, ...linking };

/** Null while the player is still at the service. */
function returnedOf(asked: ApiResult<OAuthAttemptAnswer, AccountError>): Returned | null {
  if (!asked.ok) return asked;
  const { value } = asked;
  return value.state === 'pending' ? null : { ok: true, value };
}

export function desktopDoor(client: ApiClient, shell: DesktopAccount): OutsideDoor {
  return (provider, { linking }) => {
    let cancelled = false;
    const come = async (): Promise<Returned> => {
      const route = { path: ATTEMPT_PATH, answer: OAuthAttemptSchema, refusal: AccountError };
      const base = await fastestApi();
      if (cancelled) return ENDED;
      const asked = await client.readAnswer(route, async () =>
        answered(base, await shell.signInOutside(base, provider, linking ?? null)),
      );
      return returnedOf(asked) ?? ENDED;
    };
    return {
      returned: come(),
      complete: (name, terms) =>
        client.readAnswer({ path: COMPLETE_PATH, answer: SignedInSchema, refusal: AccountError }, async () =>
          answered(await fastestApi(), await shell.completeOutside(name, terms)),
        ),
      cancel() {
        cancelled = true;
        void shell.cancelOutside();
      },
    };
  };
}

/** The window a sign-in happens in. */
export interface SignInWindow {
  go(url: string): void;
  close(): void;
}

export interface BrowserDoorEnv {
  /** Null when the browser blocked the window. */
  readonly open: () => SignInWindow | null;
  /** Settles after `ms`, or as soon as the player is back on the page. */
  readonly pause: (ms: number) => Promise<void>;
}

const WINDOW_NAME = 'open-northland-sign-in';
const WINDOW_FEATURES = 'popup,width=520,height=720';
const ASK_EVERY_MS = 2000;
/** Answers in a row that said nothing of the attempt, such as a lost link. */
const MAX_FAILED_ASKS = 5;
const PASSING_TROUBLE: readonly string[] = ['unreachable', 'internal', 'busy', 'rateLimited'];

function openWindow(): SignInWindow | null {
  const opened = window.open('about:blank', WINDOW_NAME, WINDOW_FEATURES);
  if (opened === null) return null;
  return {
    go(url) {
      // The service's page has no business with the game's.
      opened.opener = null;
      opened.location.href = url;
    },
    close: () => opened.close(),
  };
}

function pauseOrReturn(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const back = (): void => {
      window.removeEventListener('focus', back);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(back, ms);
    window.addEventListener('focus', back);
  });
}

/** In a window of the browser. Whether the player closed it cannot be seen: the services cut its tie to
 *  this page. So the page asks the server until it knows, and the player can cancel. */
export function browserDoor(
  client: ApiClient,
  env: BrowserDoorEnv = { open: openWindow, pause: pauseOrReturn },
): OutsideDoor {
  return (provider, { linking, blocked }) => {
    const shown = env.open();
    let attempt = '';
    let cancelled = false;
    const come = async (): Promise<Returned> => {
      const begun = await client.call({
        method: 'POST',
        path: `/v1/auth/oauth/${provider}/begin`,
        body: { transport: 'cookie', ...linkRequest(linking) },
        answer: OAuthBegunAnswer,
        refusal: AccountError,
      });
      if (!begun.ok) return begun;
      if (cancelled) return ENDED;
      attempt = begun.value.attempt;
      if (shown === null) blocked(begun.value.url);
      else shown.go(begun.value.url);
      let failed = 0;
      while (!cancelled) {
        await env.pause(ASK_EVERY_MS);
        const asked = await client.call({
          method: 'POST',
          path: ATTEMPT_PATH,
          body: { attempt },
          answer: OAuthAttemptSchema,
          refusal: AccountError,
        });
        failed = !asked.ok && PASSING_TROUBLE.includes(asked.error.error) ? failed + 1 : 0;
        const returned = failed === 0 || failed === MAX_FAILED_ASKS ? returnedOf(asked) : null;
        if (returned !== null) return returned;
      }
      return ENDED;
    };
    return {
      returned: come().finally(() => shown?.close()),
      complete: (name, terms) =>
        client.call({
          method: 'POST',
          path: COMPLETE_PATH,
          body: { attempt, name, terms },
          answer: SignedInSchema,
          refusal: AccountError,
        }),
      cancel() {
        cancelled = true;
        shown?.close();
      },
    };
  };
}

/** As long as the server keeps an attempt. */
const ATTEMPT_LIFETIME_MS = 10 * 60_000;
const VERIFIER_BYTES = 32;
/** A window brings its code once, so a lost answer to it is asked for again. */
const CODE_TRIES = 3;
const CODE_RETRY_MS = 1000;

export interface LandingDoorEnv {
  readonly open: () => SignInWindow | null;
  readonly landings: (state: string) => Landings;
  readonly pause: (ms: number) => Promise<void>;
}

const landingEnv: LandingDoorEnv = {
  open: openWindow,
  landings: waitForLandings,
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/** A secret of this page, and what shows the server later that a code came to who has it. */
async function newProof(): Promise<{ readonly verifier: string; readonly challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(VERIFIER_BYTES)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/** From a page on the player's own machine to a server on another site, whose cookies do not reach it: the window
 *  comes back to `port` of this machine, where the page itself stands. */
export function landingDoor(client: ApiClient, port: number, env: LandingDoorEnv = landingEnv): OutsideDoor {
  return (provider, { linking, blocked }) => {
    const shown = env.open();
    let landings: Landings | null = null;
    let limit: ReturnType<typeof setTimeout> | undefined;
    let own = { attempt: '', verifier: '' };
    let cancelled = false;
    /** What the server says of the attempt to who brings `code`. */
    const redeem = async (code: string | null): Promise<ApiResult<OAuthAttemptAnswer, AccountError>> => {
      for (let left = CODE_TRIES; ; left--) {
        const asked = await client.call({
          method: 'POST',
          path: ATTEMPT_PATH,
          body: { ...own, ...(code === null ? {} : { code }) },
          answer: OAuthAttemptSchema,
          refusal: AccountError,
        });
        if (asked.ok || !PASSING_TROUBLE.includes(asked.error.error) || left === 1) return asked;
        await env.pause(CODE_RETRY_MS);
      }
    };
    const come = async (): Promise<Returned> => {
      const { verifier, challenge } = await newProof();
      const begun = await client.call({
        method: 'POST',
        path: `/v1/auth/oauth/${provider}/begin`,
        body: { transport: 'token', redirectPort: port, challenge, ...linkRequest(linking) },
        answer: OAuthBegunAnswer,
        refusal: AccountError,
      });
      if (!begun.ok) return begun;
      if (cancelled) return ENDED;
      const { attempt, url } = begun.value;
      own = { attempt, verifier };
      const awaited = env.landings(landingState(url));
      landings = awaited;
      limit = setTimeout(() => awaited.close(), ATTEMPT_LIFETIME_MS);
      if (shown === null) blocked(url);
      else shown.go(url);
      for (;;) {
        const landing = await awaited.next();
        if (landing === null) return ENDED;
        const returned = returnedOf(await redeem(landing.code));
        // Null for a code some page made up: the true one is still to come.
        if (returned !== null) return returned;
      }
    };
    const end = (): void => {
      clearTimeout(limit);
      landings?.close();
      shown?.close();
    };
    return {
      returned: come().finally(end),
      complete: (name, terms) =>
        client.call({
          method: 'POST',
          path: COMPLETE_PATH,
          body: { ...own, name, terms },
          answer: SignedInSchema,
          refusal: AccountError,
        }),
      cancel() {
        cancelled = true;
        end();
      },
    };
  };
}
