import { formatMessage, messages } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { menuConfirm } from '../../confirm.js';
import { ICON } from '../icons.js';
import type { NetworkRoomDeps } from './types.js';

/** The ids beside those of the seats, which are the players' indices. */
const OBSERVER = 'observer';
const BAN = 'ban';

/** The host's menu over one member: another seat, the observers, or out of the room for good. */
export function memberMenu({ client, copy }: NetworkRoomDeps) {
  let nick: string | null = null;
  // The member shown when the menu opened, so a view that reseats the row cannot redirect the pick.
  let picking: string | null = null;
  const gone = new AbortController();
  async function ban(who: string): Promise<void> {
    const sure = await menuConfirm(
      dropdown.root,
      {
        title: formatMessage(copy.banTitle, { nick: who }),
        message: copy.banPrompt,
        confirm: copy.banMember,
        cancel: messages().network.cancel,
      },
      gone.signal,
    );
    if (sure) client.banMember(who);
  }
  const dropdown = dropdownControl<string>({
    label: copy.memberMenu,
    className: 'main-menu__dropdown',
    glyph: ICON.more,
    entries: [],
    active: '',
    beforeOpen: () => {
      picking = nick;
    },
    onPick: (id) => {
      if (picking === null) return;
      if (id === BAN) void ban(picking);
      else client.moveMember(picking, id === OBSERVER ? null : Number(id));
    },
  });
  dropdown.root.classList.add('network-member-menu');
  dropdown.button.title = copy.memberMenu;
  return {
    root: dropdown.root,
    update(room: RoomView, member: string | null, seat: number | null, interactive: boolean): void {
      nick = member;
      const shown = room.creator === client.nick && interactive && member !== null;
      dropdown.root.hidden = !shown;
      if (!shown) return;
      const seats = room.seats.filter((other) => other.claimable);
      dropdown.setEntries([
        {
          group: copy.moveMember,
          choices: [
            ...seats.map((other) => ({
              id: String(other.player),
              label: `${copy.seat} ${other.player + 1}`,
              ...(other.nick === null ? {} : { detail: other.nick }),
            })),
            { id: OBSERVER, label: messages().mainMenu.lobby.observerName },
          ],
        },
        // Nobody puts themselves out of their own room.
        ...(member === client.nick ? [] : [{ id: BAN, label: copy.banMember }]),
      ]);
      dropdown.setActive(seat === null ? OBSERVER : String(seat));
    },
    dispose: (): void => gone.abort(),
  };
}
