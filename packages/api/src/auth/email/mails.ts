import type { Language } from '@open-northland/data';
import { LANGUAGE_INFO } from '@open-northland/data';
import type { Mail } from '../../mail/mailer.js';
import { MAILED_CODE_MINUTES } from './codes.js';

interface MailTexts {
  readonly subject: string;
  /** Before the code. */
  readonly confirm: string;
  /** Before the code; `{{name}}` is the account's. */
  readonly reset: string;
  /** After it. */
  readonly validity: string;
  readonly unasked: string;
}

const TEXTS: Readonly<Record<Language, MailTexts>> = {
  eng: {
    subject: 'Your Open Northland code',
    confirm: 'Type this code in Open Northland to confirm your address:',
    reset: 'Type this code in Open Northland to set a new password for the account {{name}}:',
    validity: 'The code works for {{minutes}} minutes.',
    unasked: 'If you did not ask for it, ignore this message and give the code to nobody.',
  },
  pol: {
    subject: 'Twój kod do Open Northland',
    confirm: 'Wpisz ten kod w Open Northland, żeby potwierdzić swój adres:',
    reset: 'Wpisz ten kod w Open Northland, żeby ustawić nowe hasło do konta {{name}}:',
    validity: 'Kod działa przez {{minutes}} minut.',
    unasked: 'Jeśli to nie Ty o niego prosisz, zignoruj tę wiadomość i nikomu nie podawaj kodu.',
  },
  ger: {
    subject: 'Dein Code für Open Northland',
    confirm: 'Gib diesen Code in Open Northland ein, um deine Adresse zu bestätigen:',
    reset: 'Gib diesen Code in Open Northland ein, um ein neues Passwort für das Konto {{name}} zu setzen:',
    validity: 'Der Code gilt {{minutes}} Minuten.',
    unasked: 'Falls du ihn nicht angefordert hast, ignoriere diese Nachricht und gib den Code niemandem.',
  },
  rus: {
    subject: 'Ваш код для Open Northland',
    confirm: 'Введите этот код в Open Northland, чтобы подтвердить свой адрес:',
    reset: 'Введите этот код в Open Northland, чтобы задать новый пароль для аккаунта {{name}}:',
    validity: 'Код действует {{minutes}} минут.',
    unasked: 'Если вы его не запрашивали, не обращайте внимания на это письмо и никому не сообщайте код.',
  },
  ita: {
    subject: 'Il tuo codice per Open Northland',
    confirm: 'Inserisci questo codice in Open Northland per confermare il tuo indirizzo:',
    reset:
      "Inserisci questo codice in Open Northland per impostare una nuova password per l'account {{name}}:",
    validity: 'Il codice vale {{minutes}} minuti.',
    unasked: 'Se non lo hai richiesto, ignora questo messaggio e non dare il codice a nessuno.',
  },
  chs: {
    subject: '您的 Open Northland 验证码',
    confirm: '请在 Open Northland 中输入此验证码，以确认您的邮箱地址：',
    reset: '请在 Open Northland 中输入此验证码，为账号 {{name}} 设置新密码：',
    validity: '验证码在 {{minutes}} 分钟内有效。',
    unasked: '如果这不是您本人的操作，请忽略此邮件，不要将验证码告诉任何人。',
  },
  cht: {
    subject: '您的 Open Northland 驗證碼',
    confirm: '請在 Open Northland 中輸入此驗證碼，以確認您的電子郵件地址：',
    reset: '請在 Open Northland 中輸入此驗證碼，為帳號 {{name}} 設定新密碼：',
    validity: '驗證碼在 {{minutes}} 分鐘內有效。',
    unasked: '如果這不是您本人的操作，請忽略此郵件，不要將驗證碼告訴任何人。',
  },
};

/** Names no account: anybody may type any address, and a name is text a stranger chose. */
export function confirmMail(to: string, language: Language, code: string): Mail {
  return codeMail(to, language, TEXTS[language].confirm, code);
}

/** Names the account, for a player who forgot that too. */
export function resetMail(to: string, language: Language, code: string, name: string): Mail {
  return codeMail(
    to,
    language,
    TEXTS[language].reset.replace('{{name}}', () => name),
    code,
  );
}

function codeMail(to: string, language: Language, intro: string, code: string): Mail {
  const { subject, validity, unasked } = TEXTS[language];
  const ending = `${validity.replace('{{minutes}}', String(MAILED_CODE_MINUTES))} ${unasked}`;
  const html = [
    '<!DOCTYPE html>',
    `<html lang="${LANGUAGE_INFO[language].tag}"><head><meta charset="utf-8"></head><body>`,
    `<p>${escaped(intro)}</p>`,
    `<p style="font-size:2em;letter-spacing:0.2em"><strong>${code}</strong></p>`,
    `<p>${escaped(ending)}</p>`,
    '</body></html>',
  ].join('\n');
  return { to, subject, text: `${intro}\n\n${code}\n\n${ending}\n`, html };
}

function escaped(text: string): string {
  return text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
}
