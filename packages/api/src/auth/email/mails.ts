import { FORMER_EMAIL_DAYS, type Language, MAILED_CODE_MINUTES } from '@open-northland/data';
import { mailOf } from '../../mail/letter.js';
import type { Mail } from '../../mail/mailer.js';
import type { Mailbox } from './account-emails.js';

/** The heading of a mail with a code, and what stands before the code. */
interface CodeWords {
  readonly heading: string;
  readonly text: string;
}

interface MailTexts {
  /** Of every mail with a code. */
  readonly subject: string;
  readonly signUp: CodeWords;
  /** For an address an account is about to have. */
  readonly confirm: CodeWords;
  /** `{{name}}` is the account's. */
  readonly reset: CodeWords;
  /** After the code. */
  readonly validity: string;
  readonly unasked: string;
  readonly footer: string;
  /** To the address an account had until now; `{{name}}` is the account's. */
  readonly moved: {
    readonly subject: string;
    readonly text: string;
    /** For an owner who did not do it. `{{days}}` is how long it works. */
    readonly wayBack: string;
    /** For one who did. */
    readonly own: string;
  };
}

const TEXTS: Readonly<Record<Language, MailTexts>> = {
  eng: {
    subject: 'Your Open Northland code',
    signUp: { heading: 'Welcome aboard!', text: 'Type this code in Open Northland to create your account:' },
    confirm: {
      heading: 'Confirm your address',
      text: 'Type this code in Open Northland to confirm your address:',
    },
    reset: {
      heading: 'A new password',
      text: 'Type this code in Open Northland to set a new password for the account {{name}}:',
    },
    validity: 'The code works for {{minutes}} minutes.',
    unasked: 'If you did not ask for it, ignore this message and give the code to nobody.',
    footer: 'Automatic message, no need to reply.',
    moved: {
      subject: 'Your Open Northland account has a new address',
      text: 'The account {{name}} now has another e-mail address.',
      wayBack:
        'If it was not you, choose “Forgot your password?” in the game and enter the address this message came to. It works for {{days}} more days.',
      own: 'If you made the change, there is nothing to do.',
    },
  },
  pol: {
    subject: 'Twój kod do Open Northland',
    signUp: { heading: 'Witaj na pokładzie!', text: 'Wpisz ten kod w Open Northland, żeby założyć konto:' },
    confirm: {
      heading: 'Potwierdź swój adres',
      text: 'Wpisz ten kod w Open Northland, żeby potwierdzić swój adres:',
    },
    reset: {
      heading: 'Nowe hasło',
      text: 'Wpisz ten kod w Open Northland, żeby ustawić nowe hasło do konta {{name}}:',
    },
    validity: 'Kod działa przez {{minutes}} minut.',
    unasked: 'Jeśli to nie Ty o niego prosisz, zignoruj tę wiadomość i nikomu nie podawaj kodu.',
    footer: 'Wiadomość automatyczna, nie trzeba na nią odpowiadać.',
    moved: {
      subject: 'Twoje konto Open Northland ma nowy adres',
      text: 'Konto {{name}} ma teraz inny adres e-mail.',
      wayBack:
        'Jeśli to nie Ty go zmieniasz, wybierz w grze „Nie pamiętasz hasła?” i podaj adres, na który przyszła ta wiadomość. Zadziała to jeszcze przez {{days}} dni.',
      own: 'Jeśli to Ty, nie musisz nic robić.',
    },
  },
  ger: {
    subject: 'Dein Code für Open Northland',
    signUp: {
      heading: 'Willkommen an Bord!',
      text: 'Gib diesen Code in Open Northland ein, um dein Konto zu erstellen:',
    },
    confirm: {
      heading: 'Bestätige deine Adresse',
      text: 'Gib diesen Code in Open Northland ein, um deine Adresse zu bestätigen:',
    },
    reset: {
      heading: 'Neues Passwort',
      text: 'Gib diesen Code in Open Northland ein, um ein neues Passwort für das Konto {{name}} zu setzen:',
    },
    validity: 'Der Code gilt {{minutes}} Minuten.',
    unasked: 'Falls du ihn nicht angefordert hast, ignoriere diese Nachricht und gib den Code niemandem.',
    footer: 'Automatische Nachricht, eine Antwort ist nicht nötig.',
    moved: {
      subject: 'Dein Konto bei Open Northland hat eine neue Adresse',
      text: 'Das Konto {{name}} hat jetzt eine andere E-Mail-Adresse.',
      wayBack:
        'Falls du das nicht warst, wähle im Spiel „Passwort vergessen?“ und gib die Adresse ein, an die diese Nachricht ging. Das geht noch {{days}} Tage lang.',
      own: 'Falls du es warst, musst du nichts tun.',
    },
  },
  rus: {
    subject: 'Ваш код для Open Northland',
    signUp: {
      heading: 'Добро пожаловать на борт!',
      text: 'Введите этот код в Open Northland, чтобы создать аккаунт:',
    },
    confirm: {
      heading: 'Подтвердите свой адрес',
      text: 'Введите этот код в Open Northland, чтобы подтвердить свой адрес:',
    },
    reset: {
      heading: 'Новый пароль',
      text: 'Введите этот код в Open Northland, чтобы задать новый пароль для аккаунта {{name}}:',
    },
    validity: 'Код действует {{minutes}} минут.',
    unasked: 'Если вы его не запрашивали, не обращайте внимания на это письмо и никому не сообщайте код.',
    footer: 'Автоматическое письмо, отвечать на него не нужно.',
    moved: {
      subject: 'У вашего аккаунта Open Northland новый адрес',
      text: 'У аккаунта {{name}} теперь другой адрес почты.',
      wayBack:
        'Если это сделали не вы, выберите в игре «Забыли пароль?» и укажите адрес, на который пришло это письмо. Это сработает ещё в течение {{days}} дней.',
      own: 'Если это сделали вы, ничего делать не нужно.',
    },
  },
  ita: {
    subject: 'Il tuo codice per Open Northland',
    signUp: {
      heading: 'Ti diamo il benvenuto a bordo!',
      text: 'Inserisci questo codice in Open Northland per creare il tuo account:',
    },
    confirm: {
      heading: 'Conferma il tuo indirizzo',
      text: 'Inserisci questo codice in Open Northland per confermare il tuo indirizzo:',
    },
    reset: {
      heading: 'Nuova password',
      text: "Inserisci questo codice in Open Northland per impostare una nuova password per l'account {{name}}:",
    },
    validity: 'Il codice vale {{minutes}} minuti.',
    unasked: 'Se non lo hai richiesto, ignora questo messaggio e non dare il codice a nessuno.',
    footer: 'Messaggio automatico, non serve rispondere.',
    moved: {
      subject: 'Il tuo account di Open Northland ha un nuovo indirizzo',
      text: "L'account {{name}} ha ora un altro indirizzo e-mail.",
      wayBack:
        "Se non sei stato tu, scegli «Password dimenticata?» nel gioco e inserisci l'indirizzo a cui è arrivato questo messaggio. Funziona ancora per {{days}} giorni.",
      own: 'Se sei stato tu, non devi fare nulla.',
    },
  },
  chs: {
    subject: '您的 Open Northland 验证码',
    signUp: { heading: '欢迎登船！', text: '请在 Open Northland 中输入此验证码，以创建您的账号：' },
    confirm: {
      heading: '确认您的邮箱地址',
      text: '请在 Open Northland 中输入此验证码，以确认您的邮箱地址：',
    },
    reset: {
      heading: '设置新密码',
      text: '请在 Open Northland 中输入此验证码，为账号 {{name}} 设置新密码：',
    },
    validity: '验证码在 {{minutes}} 分钟内有效。',
    unasked: '如果这不是您本人的操作，请忽略此邮件，不要将验证码告诉任何人。',
    footer: '此邮件由系统自动发送，无需回复。',
    moved: {
      subject: '您的 Open Northland 账号更换了邮箱地址',
      text: '账号 {{name}} 现在使用另一个邮箱地址。',
      wayBack:
        '如果这不是您本人的操作，请在游戏中选择“忘记密码？”，并输入收到此邮件的地址。此方法在 {{days}} 天内有效。',
      own: '如果是您本人的操作，无需处理。',
    },
  },
  cht: {
    subject: '您的 Open Northland 驗證碼',
    signUp: { heading: '歡迎登船！', text: '請在 Open Northland 中輸入此驗證碼，以建立您的帳號：' },
    confirm: {
      heading: '確認您的電子郵件地址',
      text: '請在 Open Northland 中輸入此驗證碼，以確認您的電子郵件地址：',
    },
    reset: {
      heading: '設定新密碼',
      text: '請在 Open Northland 中輸入此驗證碼，為帳號 {{name}} 設定新密碼：',
    },
    validity: '驗證碼在 {{minutes}} 分鐘內有效。',
    unasked: '如果這不是您本人的操作，請忽略此郵件，不要將驗證碼告訴任何人。',
    footer: '此郵件由系統自動寄出，無需回覆。',
    moved: {
      subject: '您的 Open Northland 帳號更換了電子郵件地址',
      text: '帳號 {{name}} 現在使用另一個電子郵件地址。',
      wayBack:
        '如果這不是您本人的操作，請在遊戲中選擇「忘記密碼？」，並輸入收到此郵件的地址。此方法在 {{days}} 天內有效。',
      own: '如果是您本人的操作，無需處理。',
    },
  },
};

/** Like `confirmMail`, names nobody: anybody may type any address, and a name is text a stranger chose. */
export function signUpMail(to: string, language: Language, code: string): Mail {
  return codeMail(to, language, TEXTS[language].signUp, code);
}

export function confirmMail(to: string, language: Language, code: string): Mail {
  return codeMail(to, language, TEXTS[language].confirm, code);
}

/** Names the account, for a player who forgot that too. */
export function resetMail(to: string, language: Language, code: string, name: string): Mail {
  return codeMail(to, language, TEXTS[language].reset, code, name);
}

/** To the address an account had, once another took its place: the one place where its owner hears of a thief.
 *  So it is in the language that address was confirmed in, not one the thief asks for. `leadsBack` is whether a
 *  reset still works by it. */
export function movedMail({ address, language }: Mailbox, name: string, leadsBack: boolean): Mail {
  const { moved, footer } = TEXTS[language];
  return mailOf({
    to: address,
    language,
    subject: moved.subject,
    heading: moved.subject,
    body: [
      { text: moved.text, name },
      ...(leadsBack ? [{ text: moved.wayBack.replace('{{days}}', String(FORMER_EMAIL_DAYS)) }] : []),
    ],
    unasked: moved.own,
    footer,
  });
}

function codeMail(to: string, language: Language, words: CodeWords, digits: string, name = ''): Mail {
  const { subject, validity, unasked, footer } = TEXTS[language];
  return mailOf({
    to,
    language,
    subject,
    heading: words.heading,
    body: [{ text: words.text, name }],
    code: { digits, validity: validity.replace('{{minutes}}', String(MAILED_CODE_MINUTES)) },
    unasked,
    footer,
  });
}
