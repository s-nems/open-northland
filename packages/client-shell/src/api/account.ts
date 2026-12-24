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
  NewCodeAnswer,
  type OutsideLogin,
  type RecoverRequest,
  RecoveryCodeAnswer,
  type RegisterRequest,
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

/** The name of the account last signed in on this machine, shown before the server is asked. */
export interface RememberedName {
  read(): string | null;
  write(name: string | null): void;
}

export interface PlayerAccountDeps {
  readonly client: ApiClient;
  readonly remembered: RememberedName;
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
  private offered: AuthFeatures | null = null;

  constructor(private readonly deps: PlayerAccountDeps) {
    this.client = deps.client;
    this.client.onSignedOut(() => this.become(null));
  }

  /** Who is signed in; null for nobody, undefined while the server was not asked. */
  get current(): Account | null | undefined {
    return this.known;
  }

  /** The name to show: the account's, or before the server was asked the one it last had here. */
  get name(): string | null {
    return this.known === undefined ? this.deps.remembered.read() : (this.known?.name ?? null);
  }

  /** Calls `listener` when somebody signs in or out or the account changes; the answer stops it. */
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
    return asked.error.error === 'signedOut' ? { ok: true, value: null } : asked;
  }

  /** The ways in this server offers and this page can use, asked once unless `fresh`. */
  async features(fresh = false): Promise<ApiResult<AuthFeatures>> {
    if (this.offered !== null && !fresh) return { ok: true, value: this.offered };
    const asked = await this.client.call({
      method: 'GET',
      path: '/v1/auth/features',
      answer: AuthFeatures,
      refusal: RequestError,
    });
    if (!asked.ok) return asked;
    const usable = (await this.deps.outside()) !== null;
    const { google, discord } = asked.value;
    this.offered = { ...asked.value, google: google && usable, discord: discord && usable };
    return { ok: true, value: this.offered };
  }

  register(typed: Typed<RegisterRequest>): Promise<AccountResult<NewCodeAnswer>> {
    return this.signingIn('/v1/auth/register', typed, NewCodeAnswer);
  }

  signIn(typed: Typed<LoginRequest>): Promise<AccountResult<SignedInAnswer>> {
    return this.signingIn('/v1/auth/login', typed, SignedInAnswer);
  }

  /** With the recovery code, for a new password. */
  recover(typed: Typed<RecoverRequest>): Promise<AccountResult<NewCodeAnswer>> {
    return this.signingIn('/v1/auth/recover', typed, NewCodeAnswer);
  }

  /** Has a code sent to the address, whether or not an account has it. */
  sendReset(typed: Pick<SetEmailRequest, 'email' | 'language'>): Promise<AccountResult<EmailResetAnswer>> {
    return this.post('/v1/auth/email/reset', typed, EmailResetAnswer);
  }

  confirmReset(typed: Typed<EmailResetConfirmRequest>): Promise<AccountResult<NewCodeAnswer>> {
    return this.signingIn('/v1/auth/email/reset/confirm', typed, NewCodeAnswer);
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

  /** The code before it stops working. */
  newRecoveryCode(confirm: ConfirmRequest): Promise<AccountResult<RecoveryCodeAnswer>> {
    return this.post('/v1/auth/recovery-code', confirm, RecoveryCodeAnswer);
  }

  /** The address counts once `confirmEmail` brings the code sent to it. */
  setEmail(typed: SetEmailRequest): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/email', typed);
  }

  confirmEmail(code: string): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/email/confirm', { code });
  }

  removeEmail(confirm: ConfirmRequest): Promise<AccountResult<AccountAnswer>> {
    return this.changing('/v1/auth/email/remove', confirm);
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

  private become(account: Account | null): Account | null {
    this.known = account;
    this.deps.remembered.write(account?.name ?? null);
    for (const listener of [...this.listeners]) listener();
    return account;
  }
}
