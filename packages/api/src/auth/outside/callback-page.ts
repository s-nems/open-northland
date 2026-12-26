import { createHash } from 'node:crypto';
import type { OutgoingHttpHeaders } from 'node:http';
import {
  LANGUAGE_INFO,
  LANGUAGES,
  type Language,
  SIGN_IN_PAGE_STYLE,
  type SignInEnding,
  signInPage,
} from '@open-northland/data';

/** Closes the popup where the browser lets it; the text is for where it does not. */
const CLOSE = 'window.close()';
const sourceHash = (source: string): string =>
  `'sha256-${createHash('sha256').update(source).digest('base64')}'`;

/** Nothing but the page's own style and script runs, nobody frames it, and its address, which holds the
 *  sign-in's code, goes nowhere. */
export const CALLBACK_HEADERS: OutgoingHttpHeaders = {
  'content-security-policy': [
    "default-src 'none'",
    `style-src ${sourceHash(SIGN_IN_PAGE_STYLE)}`,
    `script-src ${sourceHash(CLOSE)}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

/** The page a sign-in ends on in the browser's window. It takes nothing from the request but a language. */
export function callbackPage(ending: SignInEnding, acceptLanguage: string | undefined): string {
  return signInPage(ending, languageOf(acceptLanguage), ending === 'done' ? CLOSE : null);
}

/** Tags of Chinese in traditional characters; any other Chinese is read as simplified. */
const TRADITIONAL_CHINESE = /^zh-(?:hant|tw|hk|mo)\b/;

/** The first of the browser's languages the game speaks, else English. Browsers list them by preference. */
function languageOf(acceptLanguage = ''): Language {
  for (const range of acceptLanguage.toLowerCase().split(',')) {
    const tag = range.split(';', 1)[0]?.trim() ?? '';
    if (TRADITIONAL_CHINESE.test(tag)) return 'cht';
    const [wanted] = tag.split('-');
    const found = LANGUAGES.find((code) => LANGUAGE_INFO[code].tag.split('-')[0] === wanted);
    if (found !== undefined) return found;
  }
  return 'eng';
}
