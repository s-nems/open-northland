import { LANGUAGE_INFO, type Language } from '../../languages.js';

/** What a browser shows when a sign-in through another service is over, of the server or of the desktop app:
 *  back to the game, the player said no, or once more. */
export type SignInEnding = 'done' | 'cancelled' | 'failed';

const TEXTS: Readonly<Record<Language, Readonly<Record<SignInEnding, string>>>> = {
  eng: {
    done: 'You can close this page and go back to the game.',
    cancelled: 'You did not sign in. You can close this page and go back to the game.',
    failed: 'The sign-in did not work. Close this page and try again in the game.',
  },
  pol: {
    done: 'Możesz zamknąć tę stronę i wrócić do gry.',
    cancelled: 'Logowanie przerwane. Możesz zamknąć tę stronę i wrócić do gry.',
    failed: 'Logowanie się nie udało. Zamknij tę stronę i spróbuj jeszcze raz w grze.',
  },
  ger: {
    done: 'Du kannst diese Seite schließen und zum Spiel zurückkehren.',
    cancelled: 'Anmeldung abgebrochen. Du kannst diese Seite schließen und zum Spiel zurückkehren.',
    failed: 'Die Anmeldung hat nicht geklappt. Schließe diese Seite und versuche es im Spiel noch einmal.',
  },
  rus: {
    done: 'Можно закрыть эту страницу и вернуться в игру.',
    cancelled: 'Вход отменён. Можно закрыть эту страницу и вернуться в игру.',
    failed: 'Войти не удалось. Закройте эту страницу и попробуйте ещё раз в игре.',
  },
  ita: {
    done: 'Puoi chiudere questa pagina e tornare al gioco.',
    cancelled: 'Accesso annullato. Puoi chiudere questa pagina e tornare al gioco.',
    failed: 'Accesso non riuscito. Chiudi questa pagina e riprova nel gioco.',
  },
  chs: {
    done: '您可以关闭此页面并返回游戏。',
    cancelled: '登录已取消。您可以关闭此页面并返回游戏。',
    failed: '登录失败。请关闭此页面，然后在游戏中重试。',
  },
  cht: {
    done: '您可以關閉此頁面並返回遊戲。',
    cancelled: '登入已取消。您可以關閉此頁面並返回遊戲。',
    failed: '登入失敗。請關閉此頁面，然後在遊戲中重試。',
  },
};

/** All of the page's style, for a policy that allows it by its hash. */
export const SIGN_IN_PAGE_STYLE =
  'body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;padding:1rem;' +
  'box-sizing:border-box;font:1.1rem/1.5 system-ui,sans-serif;background:#1f1a14;color:#eee3cd}';

/** The page as a whole document. Nothing in it comes from the request; `script` runs once it is shown. */
export function signInPage(ending: SignInEnding, language: Language, script: string | null = null): string {
  return [
    '<!DOCTYPE html>',
    `<html lang="${LANGUAGE_INFO[language].tag}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width">',
    `<title>Open Northland</title><style>${SIGN_IN_PAGE_STYLE}</style></head>`,
    `<body><p>${TEXTS[language][ending]}</p>`,
    ...(script === null ? [] : [`<script>${script}</script>`]),
    '</body></html>',
  ].join('\n');
}
