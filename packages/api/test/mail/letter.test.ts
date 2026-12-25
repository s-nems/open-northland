import { expect, it } from 'vitest';
import { type Letter, mailOf } from '../../src/mail/letter.js';

const LETTER: Letter = {
  to: 'anna@mail.example',
  language: 'pol',
  subject: 'Your code',
  heading: 'A new password',
  body: [{ text: 'For the account {{name}}:', name: '<b>$&</b>' }],
  code: { digits: '012345', validity: 'It works for 15 minutes.' },
  unasked: 'Ignore it.',
  footer: 'No need to reply.',
};

it('says the same in both forms, whatever an account is called', () => {
  const { text, html } = mailOf(LETTER);
  expect(text).toBe(
    'For the account <b>$&</b>:\n\n012345\n\nIt works for 15 minutes.\n\nIgnore it.\n\nNo need to reply.\n',
  );
  expect(html).toContain('<html lang="pl">');
  expect(html).toContain('&#60;b&#62;$&#38;&#60;/b&#62;');
  for (const said of [LETTER.heading, '>012345<', LETTER.code?.validity, LETTER.unasked, LETTER.footer])
    expect(html).toContain(said);
});

it('shows only pictures that travel with the mail', () => {
  const { html, images } = mailOf(LETTER);
  const shown = [...html.matchAll(/src="([^"]*)"/g)].map(([, source]) => source);
  expect(shown).toEqual(images.map(({ id }) => `cid:${id}`));
  for (const { base64 } of images)
    expect(Buffer.from(base64, 'base64').subarray(1, 4).toString()).toBe('PNG');
});
