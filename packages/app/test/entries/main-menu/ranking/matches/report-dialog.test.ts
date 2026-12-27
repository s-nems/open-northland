// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import { reportDialog } from '../../../../../src/entries/main-menu/ranking/matches/report-dialog.js';
import { accountId, MATCH } from '../server.js';

afterEach(() => document.body.replaceChildren());

type Report = Parameters<typeof reportDialog>[0]['report'];

const dialog = () => document.querySelector('dialog');
const note = () => dialog()?.querySelector('textarea') ?? document.createElement('textarea');
const send = () => dialog()?.querySelector('form')?.requestSubmit();
const said = () => dialog()?.querySelector('[role="status"]')?.textContent;

it('keeps what was written until the server takes it, a match it has not heard of yet included', async () => {
  const report = vi.fn<Report>(async () => ({ ok: false, error: { error: 'notFound' } }));
  const sent = vi.fn();
  const { open } = reportDialog({ report }, MATCH.id, [{ id: accountId(2), name: 'Astrid' }], sent);
  open();
  expect(dialog()?.querySelector('h2')?.textContent).toContain('Astrid');
  note().value = 'Rude';
  send();
  const copy = messages().ranking.report;
  await vi.waitFor(() => expect(said()).toBe(copy.notYet));

  const below = vi.fn();
  document.body.addEventListener('keydown', below, { once: true });
  note().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect([dialog(), below.mock.calls.length, sent.mock.calls.length]).toEqual([null, 0, 0]);

  open();
  expect(note().value).toBe('Rude');
  report.mockResolvedValue({ ok: true, value: undefined });
  send();
  await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
  expect(report).toHaveBeenLastCalledWith(MATCH.id, {
    player: accountId(2),
    reason: 'cheating',
    note: 'Rude',
  });
  expect(dialog()).toBeNull();
});
