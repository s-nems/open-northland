import type { RoomSeatView, RoomView, VacantSeatMode } from '@open-northland/net-protocol';
import { components } from '@open-northland/sim';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { vacantId, vacantLabel } from '../../lobby/local-seats.js';
import type { VacantChoice } from '../../lobby/roster-state.js';
import type { NetworkRoomDeps } from './types.js';

const { COMPUTER_DIFFICULTIES } = components;
const VACANT_ORDER: readonly VacantSeatMode[] = ['map-ai', 'computer', 'idle', 'absent'];
/** The choice of the set-everyone menu that names it and sets nothing. */
const UNSET = '';

/** Who may play `seat` while nobody sits in it, each computer with how hard it plays. */
function choicesOf(seat: RoomSeatView): readonly VacantChoice[] {
  return VACANT_ORDER.filter((mode) => seat.offers.includes(mode)).flatMap((mode): readonly VacantChoice[] =>
    seat.difficulty !== undefined && (mode === 'computer' || mode === 'map-ai')
      ? COMPUTER_DIFFICULTIES.map((difficulty) => ({ mode, difficulty }))
      : [{ mode }],
  );
}

/** Who plays the vacant `seat` now; null for one a person sits in. */
export function vacantNow({ mode, difficulty }: RoomSeatView): VacantChoice | null {
  if (mode === 'human') return null;
  return difficulty !== undefined && (mode === 'computer' || mode === 'map-ai')
    ? { mode, difficulty }
    : { mode };
}

const entriesOf = (choices: readonly VacantChoice[], resumed: boolean): readonly DropdownChoice<string>[] =>
  choices.map((choice) => ({
    id: vacantId(choice),
    label: vacantLabel(choice),
    // A resumed save's world is already built, so there is nothing left to take off the map.
    disabled: resumed && choice.mode === 'absent',
  }));

/** The host's choice of who plays the seat `player` while nobody sits in it. */
export function vacantControl({ client, copy }: Pick<NetworkRoomDeps, 'client' | 'copy'>, player: number) {
  let choices: readonly VacantChoice[] = [];
  const dropdown = dropdownControl<string>({
    label: copy.seatMode,
    className: 'main-menu__dropdown',
    entries: [],
    active: '',
    onPick: (id) => {
      const choice = choices.find((each) => vacantId(each) === id);
      if (choice !== undefined) client.setSeat(player, choice);
    },
  });
  dropdown.root.classList.add('main-menu__lobby-control');
  return {
    root: dropdown.root,
    update(room: RoomView, seat: RoomSeatView, disabled: boolean): void {
      const now = vacantNow(seat);
      if (now === null) return;
      choices = choicesOf(seat);
      dropdown.setEntries(entriesOf(choices, room.settings.initialSave !== undefined));
      dropdown.setActive(vacantId(now));
      dropdown.setDisabled(disabled);
    },
    /** Whether there is anything to choose. */
    offers: (seat: RoomSeatView): boolean => choicesOf(seat).length > 1,
  };
}

/** The host's menu that sets every free seat at once. */
export function everyVacantControl({ client, copy }: Pick<NetworkRoomDeps, 'client' | 'copy'>) {
  let free: readonly RoomSeatView[] = [];
  const dropdown = dropdownControl<string>({
    label: copy.setFree,
    className: 'main-menu__dropdown',
    entries: [],
    active: UNSET,
    onPick: (id) => {
      for (const seat of free) {
        const choice = choicesOf(seat).find((each) => vacantId(each) === id);
        const now = vacantNow(seat);
        if (choice !== undefined && now !== null && vacantId(now) !== id) client.setSeat(seat.player, choice);
      }
      dropdown.setActive(UNSET);
    },
  });
  dropdown.root.classList.add('main-menu__lobby-everyone', 'is-end');
  return {
    root: dropdown.root,
    update(room: RoomView, shown: boolean): void {
      free = room.seats.filter((seat) => seat.claimable && seat.nick === null && choicesOf(seat).length > 1);
      dropdown.root.hidden = !shown || free.length < 2;
      if (dropdown.root.hidden) return;
      const choices = new Map(free.flatMap(choicesOf).map((choice) => [vacantId(choice), choice]));
      dropdown.setEntries([
        { id: UNSET, label: copy.setFree, disabled: true },
        ...entriesOf([...choices.values()], room.settings.initialSave !== undefined),
      ]);
      dropdown.setActive(UNSET);
    },
  };
}
