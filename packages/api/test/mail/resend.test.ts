import { expect, it } from 'vitest';
import { ResendMailer } from '../../src/mail/resend.js';

it('hands a mail to Resend in both forms, and fails when it is not taken', async () => {
  const sent: unknown[] = [];
  let status = 200;
  const mailer = new ResendMailer(
    { key: 'key', from: 'The Game <codes@game.example>' },
    async (url, init) => {
      sent.push([url, init.headers.authorization, JSON.parse(init.body ?? '')]);
      return new Response('{"id":"1"}', { status });
    },
  );
  const mail = { subject: 'Your code', text: '123456', html: '<p>123456</p>' };
  await mailer.send({ to: 'anna@mail.example', ...mail });
  expect(sent).toEqual([
    [
      'https://api.resend.com/emails',
      'Bearer key',
      { from: 'The Game <codes@game.example>', to: ['anna@mail.example'], ...mail },
    ],
  ]);
  status = 429;
  await expect(mailer.send({ to: 'anna@mail.example', ...mail })).rejects.toThrow(/429/);
});
