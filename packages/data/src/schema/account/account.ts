import { z } from 'zod';
import { MAX_RAW_ACCOUNT_NAME } from './name.js';

/** What an account of the game's server looks like to its owner's game, and what the game sends to
 *  `/v1/auth/*`. Answers strip unknown keys, since the server deploys apart from the game. */

/** Opaque and random: the only name of an account that never changes. */
export const ACCOUNT_ID = /^[0-9a-z]{16}$/;

/** Characters of a password, as code points. */
export const PASSWORD_LENGTH = { min: 8, max: 256 } as const;

/** The ways into an account. */
export const ACCOUNT_LOGINS = ['password', 'google', 'discord'] as const;
export type AccountLogin = (typeof ACCOUNT_LOGINS)[number];

function isAccountLogin(name: string): name is AccountLogin {
  return (ACCOUNT_LOGINS as readonly string[]).includes(name);
}

export const Account = z.object({
  id: z.string().regex(ACCOUNT_ID),
  name: z.string(),
  createdAt: z.iso.datetime(),
  /** The confirmed or waiting recovery address with most of it hidden; null without one. */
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
  google: z.boolean(),
  discord: z.boolean(),
  email: z.boolean(),
  /** The version of the terms a new account accepts, sent back when registering. */
  terms: z.number().int().positive(),
});
export type AuthFeatures = z.infer<typeof AuthFeatures>;

/** Bounds in code units on what is typed, well above any valid value: the server normalizes these texts,
 *  which could take very long on longer ones. */
const typedName = z.string().max(MAX_RAW_ACCOUNT_NAME);
const typedPassword = z.string().max(4 * PASSWORD_LENGTH.max);
const typedCode = z.string().max(100);
const transport = z.enum(SESSION_TRANSPORTS).default('cookie');

export const RegisterRequest = z.object({
  name: typedName,
  password: typedPassword,
  /** `AuthFeatures.terms` as the player saw and accepted it. */
  terms: z.number().int().optional(),
  transport,
});
export type RegisterRequest = z.input<typeof RegisterRequest>;

export const LoginRequest = z.object({ name: typedName, password: typedPassword, transport });
export type LoginRequest = z.input<typeof LoginRequest>;

export const RecoverRequest = z.object({
  name: typedName,
  /** The recovery code, in any case and with or without its dashes. */
  code: typedCode,
  /** The new password. */
  password: typedPassword,
  transport,
});
export type RecoverRequest = z.input<typeof RecoverRequest>;

export const RenameRequest = z.object({ name: typedName });
export type RenameRequest = z.input<typeof RenameRequest>;

export const ChangePasswordRequest = z.object({
  /** The password until now; an account without one leaves it out and must have signed in just now. */
  current: typedPassword.optional(),
  password: typedPassword,
});
export type ChangePasswordRequest = z.input<typeof ChangePasswordRequest>;

/** Asks for the password again, for a new recovery code or to delete the account. */
export const ConfirmRequest = z.object({ password: typedPassword.optional() });
export type ConfirmRequest = z.input<typeof ConfirmRequest>;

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
