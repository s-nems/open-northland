import {
  type Account,
  AccountAnswer,
  AccountError,
  AuthFeatures,
  type ChangePasswordRequest,
  type ConfirmRequest,
  EmailResetAnswer,
  type EmailResetConfirmRequest,
  type LoginRequest,
  MAILED_CODE_MINUTES,
  type OutsideLogin,
  type RegisterRequest,
  RegistrationAnswer,
  RequestError,
  type AccountSession as SessionEntry,
  SessionsAnswer,
  type SetEmailRequest,
  SignedInAnswer,
} from '@open-northland/data';
import { type ApiCall, type ApiClient, type ApiResult, NO_ANSWER } from './client.js';
import type { OutsideDoor, OutsideOptions, OutsideSignIn } from './outside.js';

/** What the player types; how the page keeps the session is the client's business. */
type Typed<Request extends { transport?: unknown }> = Omit<Request, 'transport'>;
type AccountResult<Answer> = ApiResult<Answer, AccountError>;

export type KnownAccount = Pick<Account, 'id' | 'name'>;

/** A value kept beyond this page. */
export interface Kept<Value> {
  read(): Value | null;
  write(value: Value | null): void;
}

/** What the code mailed last is for: a new account, or a new password for an account that may not exist. */
export type MailedCode =
  | { readonly for: 'signUp'; readonly name: string; readonly email: string }
  | { readonly for: 'reset'; readonly email: string };

const MAILED_CODE_MS = MAILED_CODE_MINUTES * 60_000;

/** A code on its way, with what the server knows it by. The key opens nothing without the code. */
export interface AwaitedCode {
  readonly code: MailedCode;
  readonly key: string;
  readonly endsAt: number;
}

export interface PlayerAccountDeps {
  readonly client: ApiClient;
  /** The account last signed in on this machine, shown before the server is asked. */
  readonly remembered: Kept<KnownAccount>;
  /** The code a reload of the page goes on waiting for. */
  readonly awaited: Kept<AwaitedCode>;
  /** Null where this page cannot use another service to sign in. */
  readonly outside: () => Promise<OutsideDoor | null>;
}

/**
 * The player's account on the game's server, as this page knows it. Nothing is asked before something needs
 * it: a player without an account never makes the game call the server for one.
 */
export class PlayerAccount {
  private readonly client: ApiClient;
  private readonly listeners = new Set<() => void>();
  /** Undefined until the server said who is signed in. */
  private known: Account | null | undefined;
  private asking: Promise<ApiResult<Account | null>> | null = null;
  private ways: AuthFeatures | null = null;
  private askingFeatures: Promise<ApiResult<AuthFeatures>> | null = null;
  private awaited: AwaitedCode | null;

  constructor(private readonly deps: PlayerAccountDeps) {
    this.client = deps.client;
    this.awaited = deps.awaited.read();
    if (this.mailedCode === null) this.keepAwaited(null);
    this.client.onRefusal('signedOut', () => this.become(null));
    this.client.onRefusal('notOffered', () => this.askAgain());
  }

  /** Who is signed in; null for nobody, undefined while the server was not asked. */
  get current(): Account | null | undefined {
    return this.known;
  }

  /** The name to show: the account's, or before the server was asked the one it last had here. */
  get name(): string | null {
    return this.shown?.name ?? null;
  }

  /** The id of the account that `name` is of. */
  get id(): string | null {
    return this.shown?.id ?? null;
  }

  private get shown(): KnownAccount | null {
    return this.known === undefined ? this.deps.remembered.read() : this.known;
  }

  /** The code this page still waits for, so the window that asks for it may close meanwhile. */
  get mailedCode(): MailedCode | null {
    return this.awaited !== null && Date.now() < this.awaited.endsAt ? this.awaited.code : null;
  }

  /** Whether the server has accounts, as it said last; undefined until it did. */
  get offered(): boolean | undefined {
    return this.ways?.accounts;
  }

  /** Calls `listener` when somebody signs in or out, the account changes or the server's accounts are switched on
   *  or off; the answer stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Who is signed in, asked once; null for nobody. */
  async signedIn(): Promise<ApiResult<Account | null>> {
    if (this.known !== undefined) return { ok: true, value: this.known };
    this.asking ??= this.refresh().finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  /** Asks the server again. */
  async refresh(): Promise<ApiResult<Account | null>> {
    const asked = await this.client.call({
      method: 'GET',
      path: '/v1/auth/me',
      answer: AccountAnswer,
      refusal: RequestError,
    });
    if (asked.ok) return { ok: true, value: this.become(asked.value.account) };
    const { error } = asked;
    return error.error === 'signedOut' || error.error === 'notOffered'
      ? { ok: true, value: null }
      : { ok: false, error };
  }

  /** The ways in this server offers and this page can use, asked once unless `fresh`. */
  async features(fresh = false): Promise<ApiResult<AuthFeatures>> {
    if (this.ways !== null && !fresh) return { ok: true, value: this.ways };
    this.askingFeatures ??= this.askFeatures().finally(() => {
      this.askingFeatures = null;
    });
    return this.askingFeatures;
  }

  private async askFeatures(): Promise<ApiResult<AuthFeatures>> {
    const asked = await this.client.call({
      method: 'GET',
      path: '/v1/auth/features',
      answer: AuthFeatures,
      refusal: RequestError,
    });
    if (!asked.ok) return asked;
    const usable = (await this.deps.outside()) !== null;
    const { google, discord } = asked.value;
    const before = this.offered;
    this.ways = { ...asked.value, google: google && usable, discord: discord && usable };
    if (before !== undefined && before !== this.offered) {
      // The session outlives accounts that are away for a while.
      this.known = undefined;
      this.tell();
    }
    return { ok: true, value: this.ways };
  }

  /** What the server said it offers turned out to be old, if it said so already. */
  private askAgain(): void {
    if (this.ways !== null) void this.features(true);
  }

  /** Has a code sent to the address; `confirmSignUp` makes the account with it. The code of an earlier call
   *  stops working. */
  async register(typed: Typed<RegisterRequest>): Promise<AccountResult<RegistrationAnswer>> {
    const { name, email } = typed;
    const asked = await this.client.call({
      method: 'POST',
      path: '/v1/auth/register',
      body: typed,
      answer: RegistrationAnswer,
      refusal: AccountError,
      signsIn: true,
    });
    if (asked.ok) this.awaitCode({ for: 'signUp', name, email }, asked.value.registration);
    return asked;
  }

  async confirmSignUp(code: string): Promise<AccountResult<SignedInAnswer>> {
    const registration = this.awaited?.key ?? '';
    const body = { registration, code };
    return this.redeemed(this.joined(await this.post('/v1/auth/register/confirm', body, SignedInAnswer)));
  }

  signIn(typed: Typed<LoginRequest>): Promise<AccountResult<SignedInAnswer>> {
    return this.signingIn('/v1/auth/login', typed, SignedInAnswer);
  }

  /** Has a code for a new password sent to the address of an account. */
  async sendReset(
    typed: Pick<SetEmailRequest, 'email' | 'language'>,
  ): Promise<AccountResult<EmailResetAnswer>> {
    const asked = await this.post('/v1/auth/email/reset', typed, EmailResetAnswer);
    if (asked.ok) this.awaitCode({ for: 'reset', email: typed.email }, asked.value.reset);
    return asked;
  }

  async confirmReset(
    typed: Omit<Typed<EmailResetConfirmRequest>, 'reset'>,
  ): Promise<AccountResult<SignedInAnswer>> {
    const body = { reset: this.awaited?.key ?? '', ...typed };
    return this.redeemed(await this.signingIn('/v1/auth/email/reset/confirm', body, SignedInAnswer));
  }

  async signOut(): Promise<AccountResult<undefined>> {
    return this.leaving(await this.post('/v1/auth/logout', undefined, NO_ANSWER));
  }

  async delete(confirm: ConfirmRequest): Promise<AccountResult<undefined>> {
    return this.leaving(await this.post('/v1/auth/delete', confirm, NO_ANSWER));
  }

  rename(name: string): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/name', { name });
  }

  changePassword(typed: ChangePasswordRequest): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/password', typed);
  }

  /** The address counts once `confirmEmail` brings the code sent to it. */
  setEmail(typed: SetEmailRequest): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/email', typed);
  }

  confirmEmail(code: string): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/email/confirm', { code });
  }

  removeLogin(provider: OutsideLogin, confirm: ConfirmRequest): Promise<AccountResult<AccountAnswer>> {
    return this.changing(`/v1/auth/oauth/${provider}/remove`, confirm);
  }

  /** Where the account is signed in, the last used first. */
  async sessions(): Promise<AccountResult<readonly SessionEntry[]>> {
    const asked = await this.client.call({
      method: 'GET',
      path: '/v1/auth/sessions',
      answer: SessionsAnswer,
      refusal: AccountError,
    });
    return asked.ok ? { ok: true, value: asked.value.sessions } : asked;
  }

  endSession(id: string): Promise<AccountResult<undefined>> {
    return this.client.call({
      method: 'DELETE',
      path: `/v1/auth/sessions/${encodeURIComponent(id)}`,
      answer: NO_ANSWER,
      refusal: AccountError,
    });
  }

  /**
   * Signs in through another service, or adds its login. Call it straight from the player's click with the
   * `door` got beforehand, or the browser blocks the window.
   */
  signInOutside(door: OutsideDoor, provider: OutsideLogin, options: OutsideOptions): OutsideSignIn {
    const begun = door(provider, options);
    return {
      cancel: begun.cancel,
      returned: begun.returned.then((result) => {
        if (result.ok && result.value.state === 'done') this.become(result.value.account);
        return result;
      }),
      complete: async (name, terms) => this.joined(await begun.complete(name, terms)),
    };
  }

  /** Null where another service cannot be used. */
  outsideDoor(): Promise<OutsideDoor | null> {
    return this.deps.outside();
  }

  private post<Answer>(
    path: string,
    body: unknown,
    answer: ApiCall<Answer, AccountError>['answer'],
  ): Promise<AccountResult<Answer>> {
    return this.client.call({ method: 'POST', path, body, answer, refusal: AccountError });
  }

  private async signingIn<Answer extends SignedInAnswer>(
    path: string,
    body: unknown,
    answer: ApiCall<Answer, AccountError>['answer'],
  ): Promise<AccountResult<Answer>> {
    const call = { method: 'POST', path, body, answer, refusal: AccountError, signsIn: true } as const;
    return this.joined(await this.client.call(call));
  }

  private async changing(path: string, body: unknown): Promise<AccountResult<AccountAnswer>> {
    return this.joined(await this.post(path, body, AccountAnswer));
  }

  /** Takes over the account an answer shows. */
  private joined<Answer extends AccountAnswer>(result: AccountResult<Answer>): AccountResult<Answer> {
    if (result.ok) this.become(result.value.account);
    return result;
  }

  private leaving(result: AccountResult<undefined>): AccountResult<undefined> {
    if (result.ok) this.become(null);
    return result;
  }

  /** What a code brought; one that works no more is not waited for. */
  private redeemed<Answer>(result: AccountResult<Answer>): AccountResult<Answer> {
    if (!result.ok && result.error.error === 'codeEnded') this.keepAwaited(null);
    return result;
  }

  private awaitCode(code: MailedCode, key: string): void {
    this.keepAwaited({ code, key, endsAt: Date.now() + MAILED_CODE_MS });
  }

  private keepAwaited(awaited: AwaitedCode | null): void {
    this.awaited = awaited;
    this.deps.awaited.write(awaited);
  }

  private become(account: Account | null): Account | null {
    if (account !== null) this.keepAwaited(null);
    this.known = account;
    this.deps.remembered.write(account);
    this.tell();
    return account;
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
