import type { PlayerFlag, RoomView } from '@open-northland/net-protocol';
import { node } from '../../dom.js';
import { nickWithFlag } from '../flags/catalog.js';
import { withIcon } from '../icons.js';
import { memberMenu } from './member-menu.js';
import { freeSeat } from './model.js';
import type { NetworkRoomDeps } from './types.js';

/** Who watches the game without a seat in it, and the switch by which the player does. */
export function roomObservers(deps: NetworkRoomDeps) {
  const { client, copy } = deps;
  const root = withIcon(node('div', 'network-room__observers'), 'eye');
  const list = node('div', 'network-room__observer-list');
  const watch = node('button', 'main-menu__toggle');
  watch.type = 'button';
  watch.setAttribute('role', 'switch');
  watch.setAttribute('aria-label', copy.watch);
  let watches = false;
  /** The seat a player who stops watching gets: the one they had, else the first free one. */
  let seat: number | null = null;
  let left: number | null = null;
  watch.addEventListener('click', () => {
    if (!watches) client.claimSeat(null);
    else if (seat !== null) client.claimSeat(seat);
  });
  root.append(node('span', '', copy.observers), list, node('span', 'network-muted', copy.watch), watch);
  // Entries are kept by nick and moved only when the order changes: a detached one would close the host's
  // open menu.
  const entries = new Map<string, ReturnType<typeof observer>>();
  // A member keeps its flag for as long as it is in the room, so its entry takes the flag once.
  function observer(nick: string, flag: PlayerFlag | undefined) {
    const root = node('span', 'network-room__observer');
    const menu = memberMenu(deps);
    root.append(nickWithFlag('strong', '', nick, flag), menu.root);
    return {
      root,
      update(room: RoomView, connected: boolean, interactive: boolean): void {
        root.classList.toggle('is-away', !connected);
        root.title = connected ? '' : copy.disconnected;
        menu.update(room, nick === client.nick ? null : nick, null, interactive);
      },
      dispose(): void {
        menu.dispose();
        root.remove();
      },
    };
  }
  return {
    root,
    update(room: RoomView, connected: boolean): void {
      const observers = room.members.filter((member) => member.seat === null);
      for (const [nick, entry] of entries)
        if (!observers.some((member) => member.nick === nick)) {
          entry.dispose();
          entries.delete(nick);
        }
      const interactive = connected && room.state === 'lobby';
      observers.forEach((member, index) => {
        let entry = entries.get(member.nick);
        if (entry === undefined) {
          entry = observer(member.nick, member.flag);
          entries.set(member.nick, entry);
        }
        entry.update(room, member.connected, interactive);
        if (list.children.item(index) !== entry.root)
          list.insertBefore(entry.root, list.children.item(index));
      });
      const self = room.members.find((member) => member.nick === client.nick);
      left = self?.seat ?? left;
      const again = room.seats.find(({ player }) => player === left);
      seat = again?.claimable === true && again.nick === null ? again.player : freeSeat(room);
      watches = self !== undefined && self.seat === null;
      watch.classList.toggle('is-on', watches);
      watch.setAttribute('aria-checked', String(watches));
      watch.disabled = !interactive || self === undefined || (watches && seat === null);
    },
    dispose(): void {
      for (const entry of entries.values()) entry.dispose();
    },
  };
}
