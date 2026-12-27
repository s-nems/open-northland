import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import { formatAgo } from '../../age.js';
import { node, textButton } from '../../dom.js';
import { nickWithFlag } from '../flags/catalog.js';
import { ICON } from '../icons.js';
import { type OnlineRow, onlineRows } from './model.js';
import { place } from './place.js';
import type { HallDeps } from './types.js';

/** With more players online than this the ones seen before fold away. A design value. */
const FEW_ONLINE = 4;

/** Who is online and what they do, and who was there lately. */
export function hallPeople({
  client,
  self,
  official,
  openProfile,
}: Pick<HallDeps, 'client' | 'self' | 'official' | 'openProfile'>) {
  const copy = messages().network;
  const tag = bcp47Tag();
  const element = node('section', 'network-people');
  const online = node('h2', 'network-caption');
  const onlineList = node('ul');
  const fold = node('button', 'network-people__fold');
  fold.type = 'button';
  const recentList = node('ul', 'is-recent');
  element.append(online, onlineList, fold, recentList);
  /** The online list by what each line says: one that says the same stays, with the keyboard and a press on it. */
  let lines: ReadonlyMap<string, HTMLElement> = new Map();
  let unfolded = false;
  let ago: { readonly time: HTMLElement; readonly at: number }[] = [];
  fold.addEventListener('click', () => {
    unfolded = !unfolded;
    show();
  });

  const words = { hall: '', lobby: copy.inRoom, playing: copy.playing } as const satisfies Record<
    OnlineRow['where'],
    string
  >;
  const line = (row: OnlineRow, known: boolean): HTMLElement => {
    const item = node('li', `is-${row.where}${row.self ? ' is-self' : ''}`);
    const parts = [
      node('i', 'network-people__dot'),
      nickWithFlag('span', 'network-people__nick', row.nick, row.flag),
      node('span', 'network-people__where', words[row.where]),
    ];
    if (!known) {
      item.append(...parts);
      return item;
    }
    const open = textButton('network-people__open', '', () => openProfile({ name: row.name }));
    open.title = formatMessage(messages().networkRanked.room.profileOf, { nick: row.name });
    open.append(...parts);
    item.append(open);
    return item;
  };
  function show(): void {
    const now = client();
    if (now === null) return;
    const names = self();
    const rows = onlineRows(now.online, now.rooms, now.remoteRooms, names);
    online.textContent = `${copy.onlinePlayers} ${rows.length}`;
    const known = names.account !== null && official().here !== null;
    const next = new Map<string, HTMLElement>();
    for (const row of rows) {
      let key = JSON.stringify([row, known]);
      // Two players on different relays may go by one nick.
      while (next.has(key)) key += ' ';
      next.set(key, lines.get(key) ?? line(row, known));
    }
    lines = next;
    place(onlineList, [...next.values()]);
    const { recent } = now;
    const folds = rows.length > FEW_ONLINE;
    const shown = recent.length > 0 && (!folds || unfolded);
    fold.hidden = recent.length === 0;
    fold.disabled = !folds;
    fold.replaceChildren(node('span', '', `${copy.recentPlayers} ${recent.length}`));
    if (folds) fold.insertAdjacentHTML('beforeend', ICON.down);
    fold.setAttribute('aria-expanded', String(shown));
    recentList.hidden = !shown;
    ago = [];
    recentList.replaceChildren(
      ...(shown ? recent : []).map((player) => {
        const time = node('time', 'network-people__where');
        time.dateTime = new Date(player.at).toISOString();
        ago.push({ time, at: player.at });
        const item = node('li');
        item.append(
          node('i', 'network-people__dot'),
          node('span', 'network-people__nick', player.nick),
          time,
        );
        return item;
      }),
    );
    tick();
  }
  function tick(): void {
    const now = Date.now();
    for (const { time, at } of ago) {
      const text = formatAgo(at, now, tag) ?? copy.justNow;
      if (time.textContent !== text) time.textContent = text;
    }
  }
  return {
    element,
    show,
    tick,
    /** Nothing is known of them yet. */
    wait(): void {
      ago = [];
      online.textContent = copy.onlinePlayers;
      lines = new Map();
      onlineList.replaceChildren();
      recentList.replaceChildren();
      fold.hidden = true;
    },
  };
}
