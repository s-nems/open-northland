import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import {
  type Account,
  type AccountAnswer,
  checkAccountName,
  type SessionTransport,
  type SignedInAnswer,
} from '@open-northland/data';
import type { Database } from '../db/database.js';
import { type JsonAnswer, OK } from '../http/answering.js';
import type { GiveBack } from '../http/client-limits.js';
import type { JsonRoute } from '../http/json-routes.js';
import { refused } from '../http/refusal.js';
import type { Log } from '../log.js';
import type { Mailer } from '../mail/mailer.js';
import { accountRoutes } from './account-routes.js';
import { type AccountRow, AccountStore } from './accounts.js';
import { ServerCookie } from './cookies.js';
import type { DeletedAccounts } from './deleted-accounts.js';
import { AccountEmails, maskedAddress } from './email/account-emails.js';
import { emailRoutes } from './email/routes.js';
import { AuthLimits } from './limits.js';
import { isReservedName } from './name-key.js';
import { SignInAttempts } from './outside/attempts.js';
import { OutsideLoginStore } from './outside/logins.js';
import type { OutsideProvider } from './outside/provider.js';
import { outsideRoutes } from './outside/routes.js';
import { PasswordHasher } from './passwords.js';
import { accountRefused } from './refusals.js';
import { SESSION_LIFETIME_MS, type Session, SessionStore } from './sessions.js';
import { featuresRoute, signInRoutes } from './sign-in-routes.js';
import { signUpRoutes } from './sign-up-routes.js';

export const AUTH_PREFIX = '/v1/auth/';
/** How recent a sign-in must be to stand in for the password of an account that has none. */
const FRESH_SESSION_MS = 15 * 60_000;
const HASHING_RETRY_SECONDS = 3;
const BEARER = /^Bearer +([\w-]+)$/i;

export interface AuthOptions {
  readonly database: Database;
  /** False on a server without accounts: nobody is signed in, and only `features` says something. Accounts
   *  and sessions made before stay in the database. */
  readonly enabled: boolean;
  /** Told of every deletion; without it no list of them is kept. */
  readonly deletedAccounts?: DeletedAccounts;
  /** Shares the session cookie with every host below this domain; null keeps it to one host. */
  readonly cookieDomain: string | null;
  /** Whether a proxy stands in front, as for the client's address. */
  readonly trustForwardedFor: boolean;
  /** The other services people may sign in through; none when left out. */
  readonly providers?: readonly OutsideProvider[];
  /** Without one nobody can sign up with a password, set a new one or change an address. */
  readonly mailer?: Mailer | null;
  readonly log?: Log;
  /** Epoch milliseconds. */
  readonly now?: () => number;
  /** A clock that never goes back, for the rate limits and what lasts minutes. */
  readonly steadyNow?: () => number;
  readonly hasher?: PasswordHasher;
}

/** The answer to a sign-in; the browser's cookie is in its headers. */
export interface SignedIn extends JsonAnswer {
  readonly body: SignedInAnswer;
}

/**
 * Accounts and sessions. Any other part of the server asks `sessionOf` or `requireSession` who a request
 * comes from and never reads a cookie or a token itself.
 */
export class Auth {
  readonly database: Database;
  readonly enabled: boolean;
  readonly accounts: AccountStore;
  readonly sessions: SessionStore;
  readonly outsideLogins: OutsideLoginStore;
  readonly emails: AccountEmails;
  readonly mailer: Mailer | null;
  readonly limits: AuthLimits;
  readonly log: Log;
  readonly routes: readonly JsonRoute[];
  private readonly providers: readonly OutsideProvider[];
  private readonly cookie: ServerCookie;
  private readonly hasher: PasswordHasher;
  private readonly now: () => number;

  constructor(options: AuthOptions) {
    this.now = options.now ?? Date.now;
    const steadyNow = options.steadyNow ?? (() => performance.now());
    this.database = options.database;
    this.enabled = options.enabled;
    this.accounts = new AccountStore(options.database, this.now, options.deletedAccounts);
    this.sessions = new SessionStore(options.database, this.now);
    this.outsideLogins = new OutsideLoginStore(options.database, this.now);
    this.emails = new AccountEmails(options.database, this.now, steadyNow);
    this.mailer = options.mailer ?? null;
    this.limits = new AuthLimits(steadyNow);
    this.log = options.log ?? (() => undefined);
    this.providers = options.providers ?? [];
    const cookies = { domain: options.cookieDomain, behindProxy: options.trustForwardedFor };
    this.cookie = new ServerCookie('on_session', cookies);
    this.hasher = options.hasher ?? new PasswordHasher();
    const routes = [
      ...signUpRoutes(this),
      ...signInRoutes(this),
      ...accountRoutes(this),
      ...outsideRoutes(this, new SignInAttempts(steadyNow), new ServerCookie('on_sign_in', cookies)),
      ...emailRoutes(this),
    ];
    this.routes = [featuresRoute(this), ...(this.enabled ? routes : routes.map(switchedOff))];
    this.emails.forgetFormer();
  }

  /** The other service of that name, or null when this server is not registered with it. */
  provider(name: string): OutsideProvider | null {
    return this.providers.find((provider) => provider.name === name) ?? null;
  }

  /** The account as its owner's game sees it. */
  view(account: AccountRow): Account {
    return {
      id: account.id,
      name: account.name,
      createdAt: new Date(account.createdAt).toISOString(),
      email: maskedAddress(this.emails.of(account.id)),
      nextEmail: maskedAddress(this.emails.waiting.subject(account.id)),
      logins: [
        ...(account.passwordHash === null ? [] : (['password'] as const)),
        ...this.outsideLogins.of(account.id),
      ],
    };
  }

  /** The answer that shows an account to its owner's game. */
  accountAnswer(account: AccountRow): JsonAnswer {
    const body: AccountAnswer = { account: this.view(account) };
    return { status: OK, body };
  }

  /** Who the request comes from, by its bearer token or else its cookie, or null. */
  sessionOf(request: IncomingMessage): Session | null {
    if (!this.enabled) return null;
    const token = this.tokenOf(request);
    return token === null ? null : this.sessions.find(token);
  }

  /** Who the request comes from; refuses one from nobody. */
  requireSession(request: IncomingMessage): Session {
    // Not `signedOut`, at which a client that holds a token drops it: the session goes on with the accounts.
    if (!this.enabled) throw refused({ error: 'notOffered' });
    const session = this.sessionOf(request);
    // The cookie stays: this may be a late answer to a page that has signed in again since.
    if (session === null) throw refused({ error: 'signedOut' });
    return session;
  }

  /** Signs the request's client in under a new token. The session it came with ends: a token somebody
   *  planted or shared must not become a signed-in one. */
  signIn(request: IncomingMessage, account: AccountRow, transport: SessionTransport): SignedIn {
    return this.database.transaction(() => {
      this.signOut(request);
      this.emails.forgetFormer();
      const token = this.sessions.start(account.id, transport);
      const body = { account: this.view(account) };
      if (transport === 'token') {
        return { status: OK, body: { ...body, token }, headers: this.forget(request) };
      }
      const cookie = this.cookie.keep(request, token, SESSION_LIFETIME_MS);
      return { status: OK, body, headers: { 'set-cookie': cookie } };
    });
  }

  /** Ends the session the request came with and returns the headers that make the browser forget it. */
  signOut(request: IncomingMessage): OutgoingHttpHeaders {
    const token = this.tokenOf(request);
    if (token !== null) this.sessions.endToken(token);
    return this.forget(request);
  }

  /** The headers that move the end of the browser's cookie along with the session's. */
  keepCookie(request: IncomingMessage): OutgoingHttpHeaders {
    const token = this.cookie.read(request);
    return token === null ? {} : { 'set-cookie': this.cookie.keep(request, token, SESSION_LIFETIME_MS) };
  }

  /** The headers that remove the request's cookie, none when it has none. */
  forget(request: IncomingMessage): OutgoingHttpHeaders {
    return this.cookie.read(request) === null ? {} : { 'set-cookie': this.cookie.drop(request) };
  }

  /** The name an account may take, or a refusal. Whether it is taken the caller finds when it writes. */
  allowedName(raw: string): string {
    const checked = checkAccountName(raw);
    if (!checked.ok) throw accountRefused({ error: 'nameInvalid', reason: checked.problem });
    if (isReservedName(checked.name)) throw accountRefused({ error: 'nameReserved' });
    return checked.name;
  }

  /**
   * The account of somebody signed in who proved again that it is theirs, before a change a stolen
   * session must not make: by the password, or without one by having signed in just now. `address` is their
   * client's.
   */
  async confirmed(session: Session, password: string | undefined, address: string): Promise<AccountRow> {
    const account = this.accounts.byId(session.accountId);
    if (account === null) throw refused({ error: 'signedOut' });
    if (account.passwordHash === null) {
      const age = this.now() - session.createdAt;
      if (age < 0 || age > FRESH_SESSION_MS) throw accountRefused({ error: 'signInAgain' });
      return account;
    }
    this.refuseWhileBusy();
    const giveBack = this.limits.confirmation(address, account.id);
    if (!(await this.verify(password ?? '', account.passwordHash, giveBack))) {
      throw accountRefused({ error: 'wrongPassword' });
    }
    // The hash took a while: the session may have ended or the password changed since.
    if (!this.sessions.has(account.id, session.id)) throw refused({ error: 'signedOut' });
    const current = this.accounts.byId(account.id);
    if (current === null || current.passwordHash !== account.passwordHash) {
      throw accountRefused({ error: 'wrongPassword' });
    }
    return current;
  }

  /** Refuses the request while its password could not be hashed. Asked before anything is counted, so a busy
   *  server costs nobody a try, and without an `await` before the hash, or the queue may be full by then. */
  refuseWhileBusy(): void {
    if (this.hasher.full) throw refused({ error: 'busy', retryAfterSeconds: HASHING_RETRY_SECONDS });
  }

  /** Whether the password is right, which gives back the try `giveBack` stands for; without a hash to compare
   *  with it takes as long and is not. */
  async verify(password: string, hash: string | null, giveBack: GiveBack): Promise<boolean> {
    const right = await this.hasher.verify(password, hash);
    if (right) giveBack();
    return right;
  }

  async hash(password: string): Promise<string> {
    this.refuseWhileBusy();
    return this.hasher.hash(password);
  }

  private tokenOf(request: IncomingMessage): string | null {
    const { authorization } = request.headers;
    return authorization === undefined
      ? this.cookie.read(request)
      : (BEARER.exec(authorization)?.[1] ?? null);
  }
}

/** The route on a server without accounts. */
function switchedOff(route: JsonRoute): JsonRoute {
  return {
    ...route,
    takesBody: false,
    handle: () => {
      throw refused({ error: 'notOffered' });
    },
  };
}
