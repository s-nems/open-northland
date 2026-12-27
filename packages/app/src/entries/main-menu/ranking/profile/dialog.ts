import { RANKED_PAGE } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import { menuDialog } from '../../network/dialog.js';
import type { RankingContext } from '../context.js';
import { failureNotice, waiting } from '../notice.js';
import { profilePanel } from './panel.js';

/** Whom a profile is of: an account, or whoever goes by the name of one. */
export type ProfileOf = { readonly account: string } | { readonly name: string };

/** The profile of a player over the lobby or a room, `anchor` being something on that screen. */
export function profileDialog(
  outside: Omit<RankingContext, 'closed'>,
  by: ProfileOf,
  anchor: HTMLElement,
  openMatch: ((id: string) => void) | null,
): { close(): void } {
  const copy = messages().ranking;
  const scope = new AbortController();
  const { body, open, close } = menuDialog({
    anchor,
    title: copy.profile.title,
    className: 'ranking',
    closed: () => scope.abort(),
  });
  const context: RankingContext = { ...outside, closed: scope.signal };
  const panel = profilePanel(
    context,
    body,
    openMatch === null
      ? null
      : ({ id }) => {
          close();
          openMatch(id);
        },
  );
  /** Only the season's table knows whose account a name is. It finds names by a part of them, so the player may
   *  stand behind a page of longer ones. */
  const find = async (name: string, offset = 0): Promise<void> => {
    body.replaceChildren(waiting());
    const answer = await context.api.ladder({ q: name, offset });
    if (scope.signal.aborted) return;
    if (!answer.ok) {
      body.replaceChildren(failureNotice(answer.error, () => void find(name, offset)));
      return;
    }
    const { rows, total } = answer.value;
    const found = rows.find(({ player }) => player.name === name);
    const next = offset + RANKED_PAGE;
    if (found !== undefined) await panel.show(found.player.id);
    else if (next < total) await find(name, next);
    else {
      const title = node('h2', 'ranking-name');
      title.append(node('bdi', '', name));
      body.replaceChildren(title, node('p', 'network-muted', copy.empty.unrated));
    }
  };
  open();
  if ('account' in by) void panel.show(by.account);
  else void find(by.name);
  return { close };
}
