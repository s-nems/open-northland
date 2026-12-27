import { readFileSync } from 'node:fs';
import { LANGUAGE_INFO, type Language } from '@open-northland/data';
import type { Mail } from './mailer.js';

/** `{{name}}` in `text` is `name`, which stands out in the page. */
interface Words {
  readonly text: string;
  readonly name?: string;
}

/** What a mail says, in the order it is read. */
export interface Letter {
  readonly to: string;
  readonly language: Language;
  readonly subject: string;
  readonly heading: string;
  readonly body: readonly Words[];
  /** The code the mail is for, with how long it works. */
  readonly code?: { readonly digits: string; readonly validity: string };
  /** For somebody who did not ask for the mail. */
  readonly unasked: string;
  /** That nobody has to answer. */
  readonly footer: string;
}

/** The game's logo at twice its size on the page, made by `npm run brand`. */
const LOGO = {
  id: 'open-northland-logo',
  filename: 'open-northland.png',
  type: 'image/png',
  base64: readFileSync(new URL('../../assets/mail-logo.png', import.meta.url)).toString('base64'),
} as const;
const LOGO_WIDTH = 200;
const LOGO_HEIGHT = 187;
const PAGE_WIDTH = 560;

/** The menu's colours: its night, a window of it and the parchment of the mission book. */
const COLOUR = {
  night: '#0c1420',
  panel: '#1f2d28',
  frame: '#7a5f40',
  gold: '#c9a262',
  brightGold: '#efd28f',
  heading: '#f6ecd4',
  text: '#f0e6cf',
  muted: '#c1baa8',
  footer: '#8f9aa8',
  parchment: '#efe0bd',
  ink: '#2a1d0f',
} as const;
/** Mail programs load no fonts, so these are the ones a system has. */
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const DIGITS = "Menlo,Consolas,'Courier New',monospace";

/** Writes a mail in both forms. The page is tables with styles on each cell, which every mail program draws,
 *  and it asks for nothing from a server: its picture travels with it. */
export function mailOf(letter: Letter): Mail {
  const { to, subject, body, code, unasked, footer } = letter;
  const plain = [
    ...body.map(({ text, name = '' }) => text.replace('{{name}}', () => name)),
    ...(code === undefined ? [] : [code.digits, code.validity]),
    unasked,
    footer,
  ];
  return { to, subject, text: `${plain.join('\n\n')}\n`, html: pageOf(letter), images: [LOGO] };
}

function pageOf({ language, subject, heading, body, code, unasked, footer }: Letter): string {
  const centred = code === undefined ? 'left' : 'center';
  return `<!DOCTYPE html>
<html lang="${LANGUAGE_INFO[language].tag}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>${escaped(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLOUR.night}">
${code === undefined ? '' : previewOf(code)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOUR.night}">
<tr><td align="center" style="padding:28px 12px 32px">
<table role="presentation" width="${PAGE_WIDTH}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${PAGE_WIDTH}px">
<tr><td align="center" style="padding:0 0 20px">
<img src="cid:${LOGO.id}" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" alt="Open Northland" style="display:block;border:0;font:bold 28px ${SERIF};color:${COLOUR.brightGold}">
</td></tr>
<tr><td bgcolor="${COLOUR.panel}" style="border:1px solid ${COLOUR.frame};border-top:4px solid ${COLOUR.gold};border-radius:4px;padding:32px 28px 28px">
<h1 style="margin:0;font:bold 27px/1.25 ${SERIF};color:${COLOUR.heading};text-align:center">${escaped(heading)}</h1>
${ORNAMENT}
${body.map((words) => paragraph(marked(words), `font-size:17px;color:${COLOUR.text};text-align:${centred}`)).join('\n')}
${code === undefined ? '' : codeBlock(code)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${COLOUR.frame};font-size:0;line-height:0;padding:0 0 16px">&nbsp;</td></tr></table>
${paragraph(escaped(unasked), `margin:0;font-size:14px;color:${COLOUR.muted};text-align:${centred}`)}
</td></tr>
<tr><td align="center" style="padding:18px 12px 0;font:13px/1.5 ${SANS};color:${COLOUR.footer}">${escaped(footer)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

/** What a list of mails shows beside the subject: the code, readable without opening the mail. */
function previewOf({ digits, validity }: NonNullable<Letter['code']>): string {
  return `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${COLOUR.night}">${digits} - ${escaped(validity)}</div>`;
}

/** A gold line with a diamond in its middle. */
const ORNAMENT = `<table role="presentation" align="center" width="220" cellpadding="0" cellspacing="0" border="0" style="margin:14px auto 22px"><tr>
<td width="45%" style="font-size:0;line-height:0"><div style="height:1px;background:${COLOUR.gold};font-size:0;line-height:0">&nbsp;</div></td>
<td width="10%" align="center" style="padding:0 8px;font:13px/1 ${SERIF};color:${COLOUR.gold}">&#9670;</td>
<td width="45%" style="font-size:0;line-height:0"><div style="height:1px;background:${COLOUR.gold};font-size:0;line-height:0">&nbsp;</div></td>
</tr></table>`;

function codeBlock({ digits, validity }: NonNullable<Letter['code']>): string {
  const half = digits.length / 2;
  // A gap and no space, so a copied code is digits alone and a phone that offers to type it in finds it. What
  // stands after the last digit is made up for on the left. As wide as a phone of 320 px has room for.
  return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:6px auto 14px"><tr>
<td align="center" bgcolor="${COLOUR.parchment}" style="border:2px solid ${COLOUR.gold};border-radius:4px;padding:15px 14px 15px 18px;font:bold 30px/1.1 ${DIGITS};letter-spacing:4px;color:${COLOUR.ink};white-space:nowrap">${digits.slice(0, half)}<span style="padding-left:12px">${digits.slice(half)}</span></td>
</tr></table>
${paragraph(escaped(validity), `margin:0 0 24px;font-size:15px;color:${COLOUR.brightGold};text-align:center`)}`;
}

function paragraph(html: string, style: string): string {
  return `<p style="margin:0 0 18px;font-family:${SANS};line-height:1.5;text-wrap:balance;${style}">${html}</p>`;
}

function marked({ text, name = '' }: Words): string {
  return escaped(text).replace(
    '{{name}}',
    () => `<strong style="color:${COLOUR.brightGold}">${escaped(name)}</strong>`,
  );
}

function escaped(text: string): string {
  return text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
}
