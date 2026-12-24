import type { SessionTransport } from '@open-northland/data';
import { newToken, sameSecret, sha256 } from '../secrets.js';
import type { OutsidePerson, OutsideProvider, SignInSecrets } from './provider.js';

/** For the player at the other service, and once more from there to the name they choose. */
const STEP_MS = 10 * 60_000;
/** How long a browser has to stay known. */
export const BROWSER_KNOWN_MS = 2 * STEP_MS;
/** Attempts held at once; past it the oldest go, so a flood cannot fill the memory. */
const MAX_ATTEMPTS = 10_000;

/** The desktop app that began a sign-in. */
export interface AppBeginner {
  /** Where it listens on `127.0.0.1` of the player's machine. */
  readonly port: number;
  /** The hash of a text only it knows (PKCE). */
  readonly challenge: string;
}

/** The account a login is added to, and the session that asked for it. */
export interface Linking {
  readonly accountId: string;
  readonly sessionId: string;
}

export type AttemptStage =
  /** Until the browser comes back, which it can do once. */
  | { readonly at: 'provider' }
  | { readonly at: 'asking' }
  | { readonly at: 'failed'; readonly error: 'signInCancelled' | 'providerFailed' }
  | {
      readonly at: 'known';
      readonly person: OutsidePerson;
      /** What the browser took to the app's port and the app has not brought yet; null for a browser. */
      readonly code: string | null;
    };

interface NewAttempt {
  readonly provider: OutsideProvider;
  readonly transport: SessionTransport;
  /** Null for a sign-in. */
  readonly linking: Linking | null;
  /** An app, or the cookie of a browser. */
  readonly beginner: AppBeginner | string;
}

export interface Attempt extends NewAttempt {
  readonly secrets: SignInSecrets;
  readonly stage: AttemptStage;
}

interface LimitedAttempt extends Attempt {
  stage: AttemptStage;
  endsAt: number;
}

/**
 * The sign-ins through other services that are under way. In memory: they last minutes, and after a
 * restart the player begins again.
 *
 * The attack to stop: somebody begins a sign-in, sends its link to a player and waits until the player,
 * who trusts the service's page, has signed in. So a sign-in counts only when it comes back to where it
 * began. A browser is known by a cookie it got at the beginning. For the app, the browser takes a one-time
 * code to a port of its own machine, and only the app that began there can use it. Without it whoever began
 * never learns who the player is. A finished sign-in slipped to a player, to have them play on a stranger's
 * account, fails the same way.
 */
export class SignInAttempts {
  /** By `state`, the hash of the attempt's id: the link shows the one and does not give away the other. */
  private readonly attempts = new Map<string, LimitedAttempt>();

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(private readonly now: () => number) {}

  /** The id its beginner asks by, and the attempt. */
  begin(begun: NewAttempt): { readonly id: string; readonly attempt: Attempt } {
    const now = this.now();
    for (const [state, { endsAt }] of this.attempts) if (endsAt <= now) this.attempts.delete(state);
    const oldest = this.attempts.size < MAX_ATTEMPTS ? undefined : this.attempts.keys().next().value;
    if (oldest !== undefined) this.attempts.delete(oldest);
    const id = newToken();
    const secrets = { state: stateOf(id), verifier: newToken(), nonce: newToken() };
    const attempt: LimitedAttempt = { ...begun, secrets, stage: { at: 'provider' }, endsAt: now + STEP_MS };
    this.attempts.set(secrets.state, attempt);
    return { id, attempt };
  }

  /** The attempt a browser comes back with from the service `from`, once, or null; `cookie` is what that
   *  browser holds. */
  comeBack(state: string, from: string | undefined, cookie: string | null): Attempt | null {
    const attempt = this.live(state);
    if (attempt === null || attempt.stage.at !== 'provider') return null;
    const { beginner, provider } = attempt;
    if (provider.name !== from || (typeof beginner === 'string' && !sameSecret(beginner, cookie ?? ''))) {
      this.end(attempt);
      return null;
    }
    attempt.stage = { at: 'asking' };
    return attempt;
  }

  /** What became of the attempt at the service. */
  settle(attempt: Attempt, stage: AttemptStage): void {
    const held = this.live(attempt.secrets.state);
    if (held === null) return;
    held.stage = stage;
    held.endsAt = this.now() + STEP_MS;
  }

  /** The attempt for who began it, by the browser's cookie or the app's `verifier`; null for others. */
  ofBeginner(id: string, cookie: string | null, verifier: string | undefined): Attempt | null {
    const attempt = this.live(stateOf(id));
    if (attempt === null) return null;
    const { beginner } = attempt;
    const theirs =
      typeof beginner === 'string'
        ? sameSecret(beginner, cookie ?? '')
        : sameSecret(beginner.challenge, sha256(verifier ?? '').toString('base64url'));
    return theirs ? attempt : null;
  }

  end(attempt: Attempt): void {
    this.attempts.delete(attempt.secrets.state);
  }

  private live(state: string): LimitedAttempt | null {
    const attempt = this.attempts.get(state);
    return attempt === undefined || attempt.endsAt <= this.now() ? null : attempt;
  }
}

function stateOf(id: string): string {
  return sha256(id).toString('base64url');
}
