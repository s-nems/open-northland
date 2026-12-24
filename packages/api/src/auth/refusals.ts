import type { AccountError } from '@open-northland/data';
import { REQUEST_ERROR_STATUS, RefusedError } from '../http/refusal.js';
import { passwordProblem } from './passwords.js';

const ERROR_STATUS: Readonly<Record<AccountError['error'], number>> = {
  ...REQUEST_ERROR_STATUS,
  termsRequired: 400,
  emailInvalid: 400,
  nameInvalid: 400,
  passwordInvalid: 400,
  wrongCredentials: 401,
  wrongRecoveryCode: 401,
  wrongPassword: 403,
  signInAgain: 403,
  signInCancelled: 403,
  wrongCode: 403,
  notOffered: 404,
  nameReserved: 409,
  nameTaken: 409,
  renameTooSoon: 409,
  loginTaken: 409,
  loginExists: 409,
  lastLogin: 409,
  emailTaken: 409,
  attemptEnded: 410,
  codeEnded: 410,
  // Not 502, which some proxies answer with a page of their own.
  providerFailed: 503,
  mailNotSent: 503,
};

/** An account route's refusal. */
export function accountRefused(body: AccountError): RefusedError {
  return new RefusedError(ERROR_STATUS[body.error], body);
}

/** Refuses a new password that is no good for the account called `name`. */
export function refuseBadPassword(password: string, name: string): void {
  const reason = passwordProblem(password, name);
  if (reason !== null) throw accountRefused({ error: 'passwordInvalid', reason });
}
