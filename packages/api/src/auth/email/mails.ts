import { LANGUAGE_INFO, type Language, MAILED_CODE_MINUTES } from '@open-northland/data';
import type { Mail } from '../../mail/mailer.js';

interface MailTexts {
  readonly subject: string;
  /** Before the code of a new account. */
  readonly signUp: string;
  /** Before the code of an address an account is about to have. */
  readonly confirm: string;
  /** Before the code; `{{name}}` is the account's. */
  readonly reset: string;
  /** After it. */
  readonly validity: string;
  readonly unasked: string;
  /** To an address that has an account, when somebody signs up with it; `{{name}}` is the account's. */
  readonly known: {
    readonly subject: string;
    readonly text: string;
    /** How to sign in to it, in the words of the game's window. */
    readonly way: string;
    readonly unasked: string;
  };
}

const TEXTS: Readonly<Record<Language, MailTexts>> = {
  eng: {
    subject: 'Your Open Northland code',
    signUp: 'Type this code in Open Northland to create your account:',
    confirm: 'Type this code in Open Northland to confirm your address:',
    reset: 'Type this code in Open Northland to set a new password for the account {{name}}:',
    validity: 'The code works for {{minutes}} minutes.',
    unasked: 'If you did not ask for it, ignore this message and give the code to nobody.',
    known: {
      subject: 'You already have an Open Northland account',
      text: 'Somebody, probably you, tried to create an Open Northland account with this address. It already belongs to the account {{name}}.',
      way: 'Sign in as you always do, for example with this address and your password. If you do not remember the password, choose “Forgot your password?” in the sign-in window.',
      unasked: 'If it was not you, ignore this message. Nothing about your account has changed.',
    },
  },
  pol: {
    subject: 'Twój kod do Open Northland',
    signUp: 'Wpisz ten kod w Open Northland, żeby założyć konto:',
    confirm: 'Wpisz ten kod w Open Northland, żeby potwierdzić swój adres:',
    reset: 'Wpisz ten kod w Open Northland, żeby ustawić nowe hasło do konta {{name}}:',
    validity: 'Kod działa przez {{minutes}} minut.',
    unasked: 'Jeśli to nie Ty o niego prosisz, zignoruj tę wiadomość i nikomu nie podawaj kodu.',
    known: {
      subject: 'Masz już konto w Open Northland',
      text: 'Ktoś, pewnie Ty, próbował założyć konto w Open Northland na ten adres. Należy on już do konta {{name}}.',
      way: 'Zaloguj się tak jak zwykle, na przykład tym adresem i hasłem. Jeśli nie pamiętasz hasła, wybierz „Nie pamiętasz hasła?” w oknie logowania.',
      unasked: 'Jeśli to nie Ty, zignoruj tę wiadomość. Na Twoim koncie nic się nie zmieniło.',
    },
  },
  ger: {
    subject: 'Dein Code für Open Northland',
    signUp: 'Gib diesen Code in Open Northland ein, um dein Konto zu erstellen:',
    confirm: 'Gib diesen Code in Open Northland ein, um deine Adresse zu bestätigen:',
    reset: 'Gib diesen Code in Open Northland ein, um ein neues Passwort für das Konto {{name}} zu setzen:',
    validity: 'Der Code gilt {{minutes}} Minuten.',
    unasked: 'Falls du ihn nicht angefordert hast, ignoriere diese Nachricht und gib den Code niemandem.',
    known: {
      subject: 'Du hast schon ein Konto bei Open Northland',
      text: 'Jemand, vermutlich du, wollte mit dieser Adresse ein Konto bei Open Northland erstellen. Sie gehört schon zum Konto {{name}}.',
      way: 'Melde dich an wie sonst, zum Beispiel mit dieser Adresse und deinem Passwort. Wenn du das Passwort nicht mehr weißt, wähle im Anmeldefenster „Passwort vergessen?“.',
      unasked:
        'Falls du es nicht warst, ignoriere diese Nachricht. An deinem Konto hat sich nichts geändert.',
    },
  },
  rus: {
    subject: 'Ваш код для Open Northland',
    signUp: 'Введите этот код в Open Northland, чтобы создать аккаунт:',
    confirm: 'Введите этот код в Open Northland, чтобы подтвердить свой адрес:',
    reset: 'Введите этот код в Open Northland, чтобы задать новый пароль для аккаунта {{name}}:',
    validity: 'Код действует {{minutes}} минут.',
    unasked: 'Если вы его не запрашивали, не обращайте внимания на это письмо и никому не сообщайте код.',
    known: {
      subject: 'У вас уже есть аккаунт в Open Northland',
      text: 'Кто-то, скорее всего вы, пытался создать аккаунт в Open Northland с этим адресом. Он уже принадлежит аккаунту {{name}}.',
      way: 'Войдите как обычно, например с этим адресом и своим паролем. Если вы не помните пароль, нажмите «Забыли пароль?» в окне входа.',
      unasked:
        'Если это были не вы, не обращайте внимания на это письмо. С вашим аккаунтом ничего не произошло.',
    },
  },
  ita: {
    subject: 'Il tuo codice per Open Northland',
    signUp: 'Inserisci questo codice in Open Northland per creare il tuo account:',
    confirm: 'Inserisci questo codice in Open Northland per confermare il tuo indirizzo:',
    reset:
      "Inserisci questo codice in Open Northland per impostare una nuova password per l'account {{name}}:",
    validity: 'Il codice vale {{minutes}} minuti.',
    unasked: 'Se non lo hai richiesto, ignora questo messaggio e non dare il codice a nessuno.',
    known: {
      subject: 'Hai già un account di Open Northland',
      text: "Qualcuno, probabilmente tu, ha provato a creare un account di Open Northland con questo indirizzo. Appartiene già all'account {{name}}.",
      way: 'Accedi come al solito, per esempio con questo indirizzo e la tua password. Se non ricordi la password, scegli «Password dimenticata?» nella finestra di accesso.',
      unasked: 'Se non sei stato tu, ignora questo messaggio. Nel tuo account non è cambiato nulla.',
    },
  },
  chs: {
    subject: '您的 Open Northland 验证码',
    signUp: '请在 Open Northland 中输入此验证码，以创建您的账号：',
    confirm: '请在 Open Northland 中输入此验证码，以确认您的邮箱地址：',
    reset: '请在 Open Northland 中输入此验证码，为账号 {{name}} 设置新密码：',
    validity: '验证码在 {{minutes}} 分钟内有效。',
    unasked: '如果这不是您本人的操作，请忽略此邮件，不要将验证码告诉任何人。',
    known: {
      subject: '您已有 Open Northland 账号',
      text: '有人（可能是您本人）尝试用此邮箱地址创建 Open Northland 账号。该地址已属于账号 {{name}}。',
      way: '请像平时一样登录，例如使用此邮箱地址和您的密码。如果忘记了密码，请在登录窗口中选择“忘记密码？”。',
      unasked: '如果这不是您本人的操作，请忽略此邮件。您的账号没有任何变化。',
    },
  },
  cht: {
    subject: '您的 Open Northland 驗證碼',
    signUp: '請在 Open Northland 中輸入此驗證碼，以建立您的帳號：',
    confirm: '請在 Open Northland 中輸入此驗證碼，以確認您的電子郵件地址：',
    reset: '請在 Open Northland 中輸入此驗證碼，為帳號 {{name}} 設定新密碼：',
    validity: '驗證碼在 {{minutes}} 分鐘內有效。',
    unasked: '如果這不是您本人的操作，請忽略此郵件，不要將驗證碼告訴任何人。',
    known: {
      subject: '您已有 Open Northland 帳號',
      text: '有人（可能是您本人）嘗試用此電子郵件地址建立 Open Northland 帳號。該地址已屬於帳號 {{name}}。',
      way: '請像平常一樣登入，例如使用此地址和您的密碼。如果忘記了密碼，請在登入視窗中選擇「忘記密碼？」。',
      unasked: '如果這不是您本人的操作，請忽略此郵件。您的帳號沒有任何變化。',
    },
  },
};

/** Like `confirmMail`, names nobody: anybody may type any address, and a name is text a stranger chose. */
export function signUpMail(to: string, language: Language, code: string): Mail {
  return codeMail(to, language, TEXTS[language].signUp, code);
}

/** To the owner of an account, in place of the code somebody asked for to make another. */
export function addressKnownMail(to: string, language: Language, name: string): Mail {
  const { subject, text, way, unasked } = TEXTS[language].known;
  return mailOf(to, language, subject, [named(text, name), way, unasked]);
}

export function confirmMail(to: string, language: Language, code: string): Mail {
  return codeMail(to, language, TEXTS[language].confirm, code);
}

/** Names the account, for a player who forgot that too. */
export function resetMail(to: string, language: Language, code: string, name: string): Mail {
  return codeMail(to, language, named(TEXTS[language].reset, name), code);
}

function named(text: string, name: string): string {
  return text.replace('{{name}}', () => name);
}

function codeMail(to: string, language: Language, intro: string, code: string): Mail {
  const { subject, validity, unasked } = TEXTS[language];
  const ending = `${validity.replace('{{minutes}}', String(MAILED_CODE_MINUTES))} ${unasked}`;
  return mailOf(to, language, subject, [intro, { code }, ending]);
}

/** A mail of one paragraph after another. */
function mailOf(
  to: string,
  language: Language,
  subject: string,
  paragraphs: readonly (string | { readonly code: string })[],
): Mail {
  const html = [
    '<!DOCTYPE html>',
    `<html lang="${LANGUAGE_INFO[language].tag}"><head><meta charset="utf-8"></head><body>`,
    ...paragraphs.map((part) =>
      typeof part === 'string'
        ? `<p>${escaped(part)}</p>`
        : `<p style="font-size:2em;letter-spacing:0.2em"><strong>${part.code}</strong></p>`,
    ),
    '</body></html>',
  ].join('\n');
  const plain = paragraphs.map((part) => (typeof part === 'string' ? part : part.code));
  return { to, subject, text: `${plain.join('\n\n')}\n`, html };
}

function escaped(text: string): string {
  return text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
}
