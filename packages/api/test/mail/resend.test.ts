import { expect, it } from 'vitest';
import { ResendMailer } from '../../src/mail/resend.js';

it('hands a mail to Resend in both forms with its pictures, and fails when it is not taken', async () => {
  const sent: unknown[] = [];
  let status = 200;
  const mailer = new ResendMailer(
    { key: 'key', from: 'The Game <codes@game.example>' },
    async (url, init) => {
      sent.push([url, init.headers.authorization, JSON.parse(init.body ?? '')]);
      return new Response('{"id":"1"}', { status });
    },
  );
  const words = { subject: 'Your code', text: '123456', html: '<img src="cid:logo">' };
  const images = [{ id: 'logo', filename: 'logo.png', type: 'image/png', base64: 'AAAA' }];
  const mail = { to: 'anna@mail.example', ...words, images };
  await mailer.send(mail);
  expect(sent).toEqual([
    [
      'https://api.resend.com/emails',
      'Bearer key',
      {
        from: 'The Game <codes@game.example>',
        to: ['anna@mail.example'],
        ...words,
        attachments: [
          { content: 'AAAA', filename: 'logo.png', content_type: 'image/png', content_id: 'logo' },
        ],
      },
    ],
  ]);
  status = 429;
  await expect(mailer.send(mail)).rejects.toThrow(/429/);
});
