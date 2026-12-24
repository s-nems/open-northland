import { z } from 'zod';

/** What an account of the game's server looks like to its owner's game, and what `/v1/auth/*` answers.
 *  Answers strip unknown keys, since the server deploys apart from the game. */

/** Opaque and random: the only name of an account that never changes. */
export const ACCOUNT_ID = /^[0-9a-z]{16}$/;

/** Characters of a password, as code points. */
export const PASSWORD_LENGTH = { min: 8, max: 256 } as const;

/** The other services an account can be signed in to through, by their name in the routes. */
export const OUTSIDE_LOGINS = ['google', 'discord'] as const;
export type OutsideLogin = (typeof OUTSIDE_LOGINS)[number];

/** The ways into an account. */
export const ACCOUNT_LOGINS = ['password', ...OUTSIDE_LOGINS] as const;
export type AccountLogin = (typeof ACCOUNT_LOGINS)[number];

function isAccountLogin(name: string): name is AccountLogin {
  return (ACCOUNT_LOGINS as readonly string[]).includes(name);
}

export const Account = z.object({
  id: z.string().regex(ACCOUNT_ID),
  name: z.string(),
  createdAt: z.iso.datetime(),
  /** The recovery address with most of it hidden, or the one still waiting for its code; null without
   *  either. */
  email: z.object({ masked: z.string(), confirmed: z.boolean() }).nullable(),
  /** A login this build does not know is left out, so a newer server does not lock an older game out. */
  logins: z.array(z.string()).transform((names) => names.filter(isAccountLogin)),
});
export type Account = z.infer<typeof Account>;

/**
 * How the game holds its session. The web game keeps an `HttpOnly` cookie its scripts cannot read; the
 * desktop app, which a site cookie does not reach, gets the token once in the answer and sends it as
 * `Authorization: Bearer`.
 */
export const SESSION_TRANSPORTS = ['cookie', 'token'] as const;
export type SessionTransport = (typeof SESSION_TRANSPORTS)[number];

/** What the server offers, so the game shows only the ways in that work. */
export const AuthFeatures = z.object({
  /** Whether anybody can sign in at all. Without it every other account route answers `notOffered`. */
  accounts: z.boolean(),
  google: z.boolean(),
  discord: z.boolean(),
  /** Whether an account can have a recovery address. */
  email: z.boolean(),
  /** The version of the terms a new account accepts, sent back when registering. */
  terms: z.number().int().positive(),
});
export type AuthFeatures = z.infer<typeof AuthFeatures>;

export const AccountAnswer = z.object({ account: Account });
export type AccountAnswer = z.infer<typeof AccountAnswer>;

/** Also the answer to a login; `token` is there only for the `token` transport. */
export const SignedInAnswer = AccountAnswer.extend({ token: z.string().optional() });
export type SignedInAnswer = z.infer<typeof SignedInAnswer>;

export const RecoveryCodeAnswer = z.object({
  /** Shown to the player once: the server keeps only its hash. */
  recoveryCode: z.string(),
});
export type RecoveryCodeAnswer = z.infer<typeof RecoveryCodeAnswer>;

/** The answer to a registration or a recovery. */
export const NewCodeAnswer = SignedInAnswer.extend(RecoveryCodeAnswer.shape);
export type NewCodeAnswer = z.infer<typeof NewCodeAnswer>;

/** A page the player types a password on: over TLS, or on their own machine in development. Nothing else is
 *  opened, whatever a server answers. */
const signInPage = z.union([
  z.url({ protocol: /^https$/ }),
  z.url({ protocol: /^http$/, hostname: /^(?:localhost|127\.0\.0\.1|\[::1\])$/ }),
]);

/** A sign-in through another service has begun. */
export const OAuthBegunAnswer = z.object({
  /** The service's page, to open in a popup or the system browser. */
  url: signInPage,
  /** Asks how the sign-in goes. Whoever began it keeps it to themselves. */
  attempt: z.string(),
});
export type OAuthBegunAnswer = z.infer<typeof OAuthBegunAnswer>;

export const OAuthAttemptAnswer = z.discriminatedUnion('state', [
  /** The player is still at the other service. */
  z.object({ state: z.literal('pending') }),
  /** Nobody has an account with this login yet: ask for a name and the terms, then `oauth/complete`. */
  z.object({ state: z.literal('needsName'), suggestedName: z.string().optional() }),
  /** Signed in, or the login added. */
  SignedInAnswer.extend({ state: z.literal('done') }),
]);
export type OAuthAttemptAnswer = z.infer<typeof OAuthAttemptAnswer>;

/** The same whether or not the address belongs to an account. */
export const EmailResetAnswer = z.object({
  /** Sent back with the code of the mail. */
  reset: z.string(),
});
export type EmailResetAnswer = z.infer<typeof EmailResetAnswer>;

export const AccountSession = z.object({
  id: z.string(),
  transport: z.enum(SESSION_TRANSPORTS),
  createdAt: z.iso.datetime(),
  /** To the hour. */
  lastSeenAt: z.iso.datetime(),
  /** The session the list was asked with. */
  current: z.boolean(),
});
export type AccountSession = z.infer<typeof AccountSession>;

export const SessionsAnswer = z.object({ sessions: z.array(AccountSession) });
export type SessionsAnswer = z.infer<typeof SessionsAnswer>;
