import type { AccountError } from '@open-northland/data';
import { REQUEST_ERROR_STATUS, RefusedError } from '../http/json-routes.js';
import { passwordProblem } from './passwords.js';

const ERROR_STATUS: Readonly<Record<AccountError['error'], number>> = {
  ...REQUEST_ERROR_STATUS,
  termsRequired: 400,
  nameInvalid: 400,
  passwordInvalid: 400,
  wrongCredentials: 401,
  wrongRecoveryCode: 401,
  wrongPassword: 403,
  signInAgain: 403,
  nameReserved: 409,
  nameTaken: 409,
  renameTooSoon: 409,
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
