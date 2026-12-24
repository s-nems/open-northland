import { z } from 'zod';
import { ACCOUNT_NAME_PROBLEMS } from './name.js';

/** Why a new password is refused. */
export const PASSWORD_PROBLEMS = [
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
  /** The same for a wrong password and an unknown name. */
  code('wrongCredentials'),
  /** The same for a wrong code and an unknown name. */
  code('wrongRecoveryCode'),
  /** The password asked again of somebody signed in. */
  code('wrongPassword'),
  /** An account without a password must sign in again before this. */
  code('signInAgain'),
]);
export type AccountError = z.infer<typeof AccountError>;
