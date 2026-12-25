import { expect, it } from 'vitest';
import { LogMailer } from '../../src/mail/log-mailer.js';

it('writes a mail to the log, where whoever tests the server reads its code', async () => {
  const lines: unknown[] = [];
  const mailer = new LogMailer((event, fields) => lines.push([event, fields]));
  await mailer.send({
    to: 'anna@mail.example',
    subject: 'Your code',
    text: '123456',
    html: '<p>123456</p>',
    images: [],
  });
  expect(lines).toEqual([['mail', { to: 'anna@mail.example', subject: 'Your code', text: '123456' }]]);
});
