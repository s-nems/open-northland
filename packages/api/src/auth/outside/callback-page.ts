import { createHash } from 'node:crypto';
import type { OutgoingHttpHeaders } from 'node:http';
import { LANGUAGE_INFO, LANGUAGES, type Language } from '@open-northland/data';

/** What the page says: the game goes on by itself, the player said no, or it has to begin again. */
export type CallbackPage = 'done' | 'cancelled' | 'failed';

const TEXTS: Readonly<Record<Language, Readonly<Record<CallbackPage, string>>>> = {
  eng: {
    done: 'You can close this window and go back to the game.',
    cancelled: 'You did not sign in. You can close this window and go back to the game.',
    failed: 'The sign-in did not work. Close this window and try again in the game.',
  },
  pol: {
    done: 'Możesz zamknąć to okno i wrócić do gry.',
    cancelled: 'Logowanie przerwane. Możesz zamknąć to okno i wrócić do gry.',
    failed: 'Logowanie się nie udało. Zamknij to okno i spróbuj jeszcze raz w grze.',
  },
  ger: {
    done: 'Du kannst dieses Fenster schließen und zum Spiel zurückkehren.',
    cancelled: 'Anmeldung abgebrochen. Du kannst dieses Fenster schließen und zum Spiel zurückkehren.',
    failed: 'Die Anmeldung hat nicht geklappt. Schließe dieses Fenster und versuche es im Spiel noch einmal.',
  },
  rus: {
    done: 'Можно закрыть это окно и вернуться в игру.',
    cancelled: 'Вход отменён. Можно закрыть это окно и вернуться в игру.',
    failed: 'Войти не удалось. Закройте это окно и попробуйте ещё раз в игре.',
  },
  ita: {
    done: 'Puoi chiudere questa finestra e tornare al gioco.',
    cancelled: 'Accesso annullato. Puoi chiudere questa finestra e tornare al gioco.',
    failed: 'Accesso non riuscito. Chiudi questa finestra e riprova nel gioco.',
  },
  chs: {
    done: '您可以关闭此窗口并返回游戏。',
    cancelled: '登录已取消。您可以关闭此窗口并返回游戏。',
    failed: '登录失败。请关闭此窗口，然后在游戏中重试。',
  },
  cht: {
    done: '您可以關閉此視窗並返回遊戲。',
    cancelled: '登入已取消。您可以關閉此視窗並返回遊戲。',
    failed: '登入失敗。請關閉此視窗，然後在遊戲中重試。',
  },
};

const STYLE =
  'body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;padding:1rem;' +
  'box-sizing:border-box;font:1.1rem/1.5 system-ui,sans-serif;background:#1f1a14;color:#eee3cd}';
/** Closes the popup where the browser lets it; the text is for where it does not. */
const CLOSE = 'window.close()';
const sourceHash = (source: string): string =>
  `'sha256-${createHash('sha256').update(source).digest('base64')}'`;

/** Nothing but the page's own style and script runs, nobody frames it, and its address, which holds the
 *  sign-in's code, goes nowhere. */
export const CALLBACK_HEADERS: OutgoingHttpHeaders = {
  'content-security-policy': [
    "default-src 'none'",
    `style-src ${sourceHash(STYLE)}`,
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
export function callbackPage(page: CallbackPage, acceptLanguage: string | undefined): string {
  const language = languageOf(acceptLanguage);
  return [
    '<!DOCTYPE html>',
    `<html lang="${LANGUAGE_INFO[language].tag}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width">',
    `<title>Open Northland</title><style>${STYLE}</style></head>`,
    `<body><p>${TEXTS[language][page]}</p>`,
    ...(page === 'done' ? [`<script>${CLOSE}</script>`] : []),
    '</body></html>',
  ].join('\n');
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
