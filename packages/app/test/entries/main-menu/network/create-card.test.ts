// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import { createRoomCard, type NewRoom } from '../../../../src/entries/main-menu/network/create-card.js';

afterEach(() => {
  document.body.replaceChildren();
});

it('locks the room with the trimmed password and leaves a blank one out', async () => {
  const create = vi.fn(async (_room: NewRoom) => undefined);
  const card = createRoomCard(create);
  document.body.append(card.element);
  const password = card.element.querySelector<HTMLInputElement>('input[type="password"]');
  if (password === null) throw new Error('no password field');
  // A saved login filled in here would lock the room unseen.
  expect(password.autocomplete).toBe('new-password');
  const submit = async (typed: string): Promise<NewRoom | undefined> => {
    password.value = typed;
    create.mockClear();
    card.element.requestSubmit();
    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
    return create.mock.calls[0]?.[0];
  };
  const name = messages().network.defaultRoomName;
  expect(await submit('  sekret ')).toEqual({ name, password: 'sekret' });
  expect(await submit('   ')).toEqual({ name });
  card.dispose();
});

it('says why no room was made and takes another try', async () => {
  const create = vi.fn(async (_room: NewRoom) => {
    throw new Error('no maps here');
  });
  const card = createRoomCard(create);
  document.body.append(card.element);
  card.element.requestSubmit();
  await vi.waitFor(() => expect(card.element.textContent).toContain('no maps here'));
  expect(card.element.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(false);
  card.dispose();
});
