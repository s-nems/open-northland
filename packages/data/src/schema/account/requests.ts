import { z } from 'zod';
import { LANGUAGES } from '../../languages.js';
import { PASSWORD_LENGTH, SESSION_TRANSPORTS } from './account.js';
import { MAX_EMAIL_ADDRESS } from './email.js';
import { MAX_RAW_ACCOUNT_NAME } from './name.js';

/** What the game sends to `/v1/auth/*`. */

/** Bounds in code units on what is typed, well above any valid value: the server normalizes these texts,
 *  which could take very long on longer ones. */
const typedName = z.string().max(MAX_RAW_ACCOUNT_NAME);
const typedPassword = z.string().max(4 * PASSWORD_LENGTH.max);
/** The 6 digits of a mail, with or without a space among them. */
const typedCode = z.string().max(100);
const typedEmail = z.string().max(2 * MAX_EMAIL_ADDRESS);
/** A random text the server or the app made. */
const secret = z.string().max(200);
const transport = z.enum(SESSION_TRANSPORTS).default('cookie');
/** `AuthFeatures.terms` as the player saw and accepted it. */
const terms = z.number().int().optional();
/** The language of the mail and, once the address is confirmed, of later notices to it; one this server does not
 *  know yet is no reason to refuse the request. */
const language = z.enum(LANGUAGES).default('eng').catch('eng');

export const RegisterRequest = z.object({
  name: typedName,
  email: typedEmail,
  password: typedPassword,
  terms,
  language,
  /** Of the session `register/confirm` starts. */
  transport,
});
export type RegisterRequest = z.input<typeof RegisterRequest>;

export const RegisterConfirmRequest = z.object({
  /** `RegistrationAnswer.registration`. */
  registration: secret,
  code: typedCode,
});
export type RegisterConfirmRequest = z.input<typeof RegisterConfirmRequest>;

export const LoginRequest = z.object({
  /** The account's name or its confirmed address. */
  login: typedEmail,
  password: typedPassword,
  transport,
});
export type LoginRequest = z.input<typeof LoginRequest>;

export const RenameRequest = z.object({ name: typedName });
export type RenameRequest = z.input<typeof RenameRequest>;

export const ChangePasswordRequest = z.object({
  /** The password until now; an account without one leaves it out and must have signed in just now. */
  current: typedPassword.optional(),
  password: typedPassword,
});
export type ChangePasswordRequest = z.input<typeof ChangePasswordRequest>;

/** Asks for the password again, before a change a stolen session must not make. */
export const ConfirmRequest = z.object({ password: typedPassword.optional() });
export type ConfirmRequest = z.input<typeof ConfirmRequest>;

/** Ports a program without special rights may listen on. */
const LISTENING_PORT = { min: 1024, max: 65_535 } as const;
/** Base64url of a SHA-256. */
const CHALLENGE = /^[\w-]{43}$/;

export const OAuthBeginRequest = z
  .object({
    /** `token` is the desktop app's way, over the system browser: it needs the two fields below. */
    transport,
    /** Where the app listens on `127.0.0.1` for `GET /?code=<code>&state=<state>`, or `/?error=<code>&state=<state>`. */
    redirectPort: z.number().int().min(LISTENING_PORT.min).max(LISTENING_PORT.max).optional(),
    /** Base64url of the SHA-256 of a random `verifier` the app sends only with the code. */
    challenge: z.string().regex(CHALLENGE).optional(),
    /** Adds the login to the account signed in, which confirms it with its password as elsewhere. */
    link: z.boolean().default(false),
    password: typedPassword.optional(),
  })
  .refine((begin) =>
    [begin.redirectPort, begin.challenge].every(
      (field) => (field !== undefined) === (begin.transport === 'token'),
    ),
  );
export type OAuthBeginRequest = z.input<typeof OAuthBeginRequest>;

export const OAuthAttemptRequest = z.object({
  attempt: secret,
  /** The desktop app's: the text its `challenge` was made of. */
  verifier: secret.optional(),
  /** The desktop app's: what the browser brought to its port. */
  code: secret.optional(),
});
export type OAuthAttemptRequest = z.input<typeof OAuthAttemptRequest>;

export const OAuthCompleteRequest = z.object({
  attempt: secret,
  verifier: secret.optional(),
  name: typedName,
  terms,
});
export type OAuthCompleteRequest = z.input<typeof OAuthCompleteRequest>;

export const SetEmailRequest = z.object({ email: typedEmail, password: typedPassword.optional(), language });
export type SetEmailRequest = z.input<typeof SetEmailRequest>;

export const ConfirmEmailRequest = z.object({ code: typedCode });
export type ConfirmEmailRequest = z.input<typeof ConfirmEmailRequest>;

export const EmailResetRequest = z.object({ email: typedEmail, language });
export type EmailResetRequest = z.input<typeof EmailResetRequest>;

export const EmailResetConfirmRequest = z.object({
  /** `EmailResetAnswer.reset`. */
  reset: secret,
  code: typedCode,
  /** The new password. */
  password: typedPassword,
  transport,
});
export type EmailResetConfirmRequest = z.input<typeof EmailResetConfirmRequest>;
