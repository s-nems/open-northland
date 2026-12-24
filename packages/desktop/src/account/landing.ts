import type { LocaleCode } from '../window/leave-prompt.js';

/** What the browser shows when a sign-in is over: back to the game, the player said no, or once more. */
export type Landing = 'done' | 'cancelled' | 'failed';

const TEXTS: Readonly<Record<LocaleCode, Readonly<Record<Landing, string>>>> = {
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

const STYLE =
  'body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;padding:1rem;' +
  'box-sizing:border-box;font:1.1rem/1.5 system-ui,sans-serif;background:#1f1a14;color:#eee3cd}';

/** The page as a whole document; nothing in it comes from the request. */
export function landingPage(landing: Landing, locale: LocaleCode): string {
  return [
    '<!DOCTYPE html>',
    '<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">',
    `<title>Open Northland</title><style>${STYLE}</style></head>`,
    `<body><p>${TEXTS[locale][landing]}</p></body></html>`,
  ].join('\n');
}
