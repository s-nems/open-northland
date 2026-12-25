import { z } from 'zod';
import { ACCOUNT_NAME_PROBLEMS } from './name.js';

/** Why a new password is refused. */
const PASSWORD_PROBLEMS = [
  'short',
  'long',
  /** One of the first passwords anybody guesses. */
  'common',
  /** The account's own name. */
  'likeName',
] as const;
export type PasswordProblem = (typeof PASSWORD_PROBLEMS)[number];

const code = <const Code extends string>(error: Code) => z.object({ error: z.literal(error) });
/** Worth another try after that many seconds, also in `Retry-After`. */
const later = { retryAfterSeconds: z.number().int().positive() };

const REQUEST_ERRORS = [
  code('badRequest'),
  /** The page's origin may not use this server. */
  code('originNotAllowed'),
  code('notFound'),
  code('methodNotAllowed'),
  code('bodyTooLarge'),
  code('bodyNotJson'),
  code('rateLimited').extend(later),
  code('busy').extend(later),
  code('internal'),
  /** No session, or one that ended. */
  code('signedOut'),
] as const;

/** What any JSON route may answer instead of its own result. The client words each code itself. */
export const RequestError = z.discriminatedUnion('error', REQUEST_ERRORS);
export type RequestError = z.infer<typeof RequestError>;

/** This server has no such way in, or sends no mail; `AuthFeatures` says so beforehand. */
const NOT_OFFERED = code('notOffered');

/** What a server may answer that is asked who is signed in. */
export const SignedInError = z.discriminatedUnion('error', [...REQUEST_ERRORS, NOT_OFFERED]);

/** What the account routes may answer instead of their result. */
export const AccountError = z.discriminatedUnion('error', [
  ...REQUEST_ERRORS,
  /** The terms are not accepted, or a newer version is in force. */
  code('termsRequired'),
  code('nameInvalid').extend({ reason: z.enum(ACCOUNT_NAME_PROBLEMS) }),
  /** The name stands for the game or the people who run it. */
  code('nameReserved'),
  /** Another account has the name or one that looks like it. */
  code('nameTaken'),
  code('renameTooSoon').extend({ availableAt: z.iso.datetime() }),
  code('passwordInvalid').extend({ reason: z.enum(PASSWORD_PROBLEMS) }),
  /** The same for a wrong password and an unknown name or address. */
  code('wrongCredentials'),
  /** The password asked again of somebody signed in. */
  code('wrongPassword'),
  /** An account without a password must sign in again before this. */
  code('signInAgain'),
  NOT_OFFERED,
  /** The sign-in through another service is over, took too long or was begun by somebody else. */
  code('attemptEnded'),
  /** The player said no at the other service. */
  code('signInCancelled'),
  /** The other service did not say who the player is. */
  code('providerFailed'),
  /** Another account signs in with that login. */
  code('loginTaken'),
  /** The account has a login of that service already. */
  code('loginExists'),
  /** Without it nobody could sign in to the account. */
  code('lastLogin'),
  code('emailInvalid'),
  /** A password needs a confirmed address first, or it could not be reset. */
  code('emailNeeded'),
  /** Another account confirmed the address; said only to who proved that it is theirs. */
  code('emailTaken'),
  code('mailNotSent'),
  /** Not the code of the mail. */
  code('wrongCode'),
  /** The code of the mail is used, too old or was guessed at: ask for a new one. */
  code('codeEnded'),
]);
export type AccountError = z.infer<typeof AccountError>;
