// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createRoomCard,
  type NewRoom,
  type RankedOffer,
} from '../../../../src/entries/main-menu/network/create-card.js';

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

it('offers a ranked room while there are ranked games, under its own ready-made name', async () => {
  const create = vi.fn(async (_room: NewRoom) => undefined);
  const card = createRoomCard(create);
  document.body.append(card.element);
  const words = messages().networkRanked.create;
  const { defaultRoomName } = messages().network;
  const [ordinary, ranked] = card.element.querySelectorAll<HTMLButtonElement>('.main-menu__seg button');
  const name = card.element.querySelector<HTMLInputElement>('input');
  if (ordinary === undefined || ranked === undefined || name === null) throw new Error('an incomplete card');
  expect(ranked.disabled).toBe(true);
  const pool = [{ map: 'forest', pairs: [[0, 1] as const] }];
  const offer = { pool, nations: [1, 2], vetoes: 0, speed: 3, peaceMinutes: 60 } as unknown as RankedOffer;
  card.offerRanked(offer);
  ranked.click();
  expect(name.value).toBe(words.defaultName);
  card.element.requestSubmit();
  await vi.waitFor(() =>
    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: words.defaultName,
      ranked: { choice: { kind: 'random' }, nations: [1, 2] },
    }),
  );
  // Ranked games close under the player's hands: the card is an ordinary one again.
  card.offerRanked(null);
  expect(name.value).toBe(defaultRoomName);
  expect(ranked.disabled).toBe(true);
  // A typed name is the player's and stays through the kinds.
  name.value = 'Rematch';
  card.offerRanked(offer);
  expect(name.value).toBe('Rematch');
  card.dispose();
});
