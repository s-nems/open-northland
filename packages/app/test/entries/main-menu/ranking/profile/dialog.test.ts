// @vitest-environment jsdom
import { RANKED_PAGE } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ProfileOf,
  profileDialog,
} from '../../../../../src/entries/main-menu/ranking/profile/dialog.js';
import { accountId, ladder, OGAR, on, PROFILE, player, type Says, served, standing } from '../server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;

function open(by: ProfileOf, says: Says, openMatch: ((id: string) => void) | null = null) {
  const { context, asked } = served(says);
  const anchor = document.body.appendChild(document.createElement('div'));
  const { close } = profileDialog(context, by, anchor, openMatch);
  return { ...on(anchor), asked, close };
}

describe('a profile over the lobby or a room', () => {
  it('is of an account, and goes when one of its matches is opened', async () => {
    const openMatch = vi.fn();
    const dialog = open({ account: OGAR }, () => PROFILE, openMatch);
    await vi.waitFor(() => expect(dialog.text('.ranking-name')).toEqual(['Ogar']));
    dialog.all('.ranking-lately button')[0]?.click();
    expect(openMatch).toHaveBeenCalledExactlyOnceWith('m1');
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('is of the account with exactly that name, behind however many longer ones', async () => {
    const longer = ladder(
      Array.from({ length: RANKED_PAGE }, (_, i) => standing(i + 1, player(i + 10, `Ogar ${i}`))),
    );
    const total = RANKED_PAGE + 1;
    const last = standing(total, player(1, 'Ogar'));
    const dialog = open({ name: 'Ogar' }, (path, query) => {
      if (path !== 'ladder') return PROFILE;
      return query.get('offset') === '0' ? { ...longer, total } : { ...ladder([last]), total, offset: 50 };
    });
    await vi.waitFor(() => expect(dialog.text('.ranking-name')).toEqual(['Ogar']));
    expect(dialog.asked.at(-1)).toBe(`players/${OGAR}`);
  });

  it('says of a name without a match in the season just that', async () => {
    const dialog = open({ name: 'Oga' }, () => ladder([standing(1, player(1, 'Ogar'))]));
    await vi.waitFor(() => expect(dialog.text('.ranking-name')).toEqual(['Oga']));
    expect(dialog.text('p')).toEqual([copy.empty.unrated]);
  });

  it('writes nothing once it is closed', async () => {
    let answer: (table: unknown) => void = () => undefined;
    const dialog = open(
      { name: 'Ogar' },
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await vi.waitFor(() => expect(dialog.asked).toHaveLength(1));
    dialog.close();
    answer(
      ladder([standing(1, player(1, 'Ogar', false)), standing(2, { ...player(2, 'x'), id: accountId(2) })]),
    );
    await new Promise((resolve) => setTimeout(resolve));
    expect(dialog.asked).toHaveLength(1);
  });
});
