import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import {
  type AccountError,
  type AccountNameProblem,
  PASSWORD_LENGTH,
  type PasswordProblem,
} from '@open-northland/data';
import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import { API_PARAM } from '@open-northland/platform/api-address';

/** What a form asks for, by which its fields and the server's refusals find each other. */
export type FieldId = 'login' | 'name' | 'password' | 'current' | 'code' | 'email';

export interface Problem {
  /** The field to mend; null for the form as a whole. */
  readonly at: FieldId | null;
  readonly text: string;
  /** This page's address with the game's own server, when only that helps. */
  readonly ownServerPage?: string;
}

function ownServerPage(): string {
  const page = new URL(window.location.href);
  page.searchParams.delete(API_PARAM);
  return page.toString();
}

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** "in 3 minutes", as the reader's language says when. */
function inTime(seconds: number): string {
  const format = new Intl.RelativeTimeFormat(bcp47Tag(), { numeric: 'always' });
  if (seconds < SECONDS_PER_MINUTE) return format.format(seconds, 'second');
  const minutes = Math.ceil(seconds / SECONDS_PER_MINUTE);
  return minutes < MINUTES_PER_HOUR
    ? format.format(minutes, 'minute')
    : format.format(Math.ceil(minutes / MINUTES_PER_HOUR), 'hour');
}

export function longDate(iso: string): string {
  return new Intl.DateTimeFormat(bcp47Tag(), { dateStyle: 'long' }).format(new Date(iso));
}

export function nameProblem(reason: AccountNameProblem): Problem {
  const copy = messages().account.errors;
  const texts = {
    short: copy.nameShort,
    long: copy.nameLong,
    characters: copy.nameCharacters,
    mixedScripts: copy.nameMixedScripts,
  } as const satisfies Record<AccountNameProblem, string>;
  return { at: 'name', text: texts[reason] };
}

export function passwordProblem(reason: PasswordProblem): Problem {
  const copy = messages().account.errors;
  const texts = {
    short: formatMessage(copy.passwordShort, { min: PASSWORD_LENGTH.min }),
    long: formatMessage(copy.passwordLong, { max: PASSWORD_LENGTH.max }),
    common: copy.passwordCommon,
    likeName: copy.passwordLikeName,
  } as const satisfies Record<PasswordProblem, string>;
  return { at: 'password', text: texts[reason] };
}

/** The server's refusal in the player's words. `service` is the other service the sign-in went through. */
export function problemOf(error: ApiRefusal<AccountError>, service = ''): Problem {
  const copy = messages().account.errors;
  const whole = (text: string): Problem => ({ at: null, text: formatMessage(text, { service }) });
  switch (error.error) {
    case 'nameInvalid':
      return nameProblem(error.reason);
    case 'passwordInvalid':
      return passwordProblem(error.reason);
    case 'nameReserved':
    case 'nameTaken':
      return { at: 'name', text: copy[error.error] };
    case 'renameTooSoon':
      return {
        at: 'name',
        text: formatMessage(copy.renameTooSoon, { date: longDate(error.availableAt) }),
      };
    case 'wrongPassword':
      return { at: 'current', text: copy.wrongPassword };
    case 'wrongCode':
      return { at: 'code', text: copy.wrongCode };
    case 'emailInvalid':
    case 'emailTaken':
    case 'emailUnknown':
      return { at: 'email', text: copy[error.error] };
    case 'rateLimited':
    case 'busy':
      return whole(formatMessage(copy[error.error], { when: inTime(error.retryAfterSeconds) }));
    case 'foreignServer': {
      // The host alone: a link's author may write whatever they like after it.
      const server = new URL(error.server).host;
      return { ...whole(formatMessage(copy.foreignServer, { server })), ownServerPage: ownServerPage() };
    }
    case 'termsRequired':
      return whole(messages().account.terms.changed);
    case 'signInAgain':
      return whole(messages().account.manage.confirmAgain);
    case 'wrongCredentials':
    case 'codeEnded':
    case 'mailNotSent':
    case 'emailNeeded':
    case 'unreachable':
    case 'internal':
    case 'signedOut':
    case 'notOffered':
    case 'signInCancelled':
    case 'providerFailed':
    case 'attemptEnded':
    case 'loginTaken':
    case 'loginExists':
    case 'lastLogin':
      return whole(copy[error.error]);
    // The game's own mistake, which the player cannot mend.
    case 'badRequest':
    case 'originNotAllowed':
    case 'notFound':
    case 'methodNotAllowed':
    case 'bodyTooLarge':
    case 'bodyNotJson':
      return whole(copy.internal);
  }
}
