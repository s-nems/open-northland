import { expect, it } from 'vitest';
import { type Letter, mailOf } from '../../src/mail/letter.js';

const LETTER: Letter = {
  to: 'anna@mail.example',
  language: 'pol',
  subject: 'Your code',
  heading: 'A new password',
  body: [{ text: 'For the account {{name}}:', name: '<b>$&</b>' }],
  code: { digits: '01234567', validity: 'It works for 15 minutes.' },
  unasked: 'Ignore it.',
  footer: 'No need to reply.',
};

it('says the same in both forms, whatever an account is called', () => {
  const { text, html } = mailOf(LETTER);
  expect(text).toBe(
    'For the account <b>$&</b>:\n\n01234567\n\nIt works for 15 minutes.\n\nIgnore it.\n\nNo need to reply.\n',
  );
  expect(html).toContain('<html lang="pl">');
  expect(html).toContain('&#60;b&#62;$&#38;&#60;/b&#62;');
  for (const said of [LETTER.heading, LETTER.code?.validity, LETTER.unasked, LETTER.footer])
    expect(html).toContain(said);
  // Beside the subject and in the page, there without a space however it is drawn.
  expect(html.replace(/<[^>]*>/g, '').match(/01234567/g)).toHaveLength(2);
});

it('shows only pictures that travel with the mail', () => {
  const { html, images } = mailOf(LETTER);
  const shown = [...html.matchAll(/src="([^"]*)"/g)].map(([, source]) => source);
  expect(shown).toEqual(images.map(({ id }) => `cid:${id}`));
  for (const { base64 } of images)
    expect(Buffer.from(base64, 'base64').subarray(1, 4).toString()).toBe('PNG');
});
