import { localizedMapText } from '@open-northland/content/map/strings';
import { currentLocale, formatMessage, messages } from '@open-northland/i18n';
import {
  type CompatibilityIssue,
  compatibilityIssues,
  type RoomMemberView,
  type RoomSeatView,
  type RoomView,
} from '@open-northland/net-protocol';
import { compatibilityIssueText } from '../../../../net/relay-reason.js';
import { memberLoadText } from '../../../../view/net/member-load.js';
import { node, textButton } from '../../dom.js';
import { mapLineup, seatStanceReader } from '../../lineup/model.js';
import { type LineupRosterPart, lineupRoster, lineupTitle, relationLine } from '../../lineup/view.js';
import { vacantLabel } from '../../lobby/local-seats.js';
import { colorChip, colorPalette } from '../../lobby-controls/color.js';
import { tribePicker } from '../../lobby-controls/tribe.js';
import { nickWithFlag } from '../flags/catalog.js';
import { withIcon } from '../icons.js';
import { memberMenu } from './member-menu.js';
import { canClaimSeat, canSetSeatLook, roomPermissions, savedSeatHint, seatCivilization } from './model.js';
import type { NetworkRoomDeps } from './types.js';
import { everyVacantControl, vacantControl, vacantNow } from './vacant.js';

/** The seats of the room's map: who sits where, what they look like, and who plays those nobody took. */
export function roomSeats(deps: NetworkRoomDeps) {
  const { client, copy } = deps;
  const lobby = messages().mainMenu.lobby;
  const root = node('div', 'main-menu__lobby-list network-room__seats');
  const everyVacant = everyVacantControl(deps);
  const rows = new Map<number, ReturnType<typeof seatRow>>();
  let shown: { readonly room: RoomView; readonly connected: boolean } | null = null;
  /** The map change the rows were made for: another map's seats offer other modes and nations. */
  let mapRevision: number | null = null;
  /** The seat whose colour palette is open; one at a time, like the local lobby. */
  let paletteSeat: number | null = null;
  const colorName = (color: number): string => messages().animation.playerColors[color] ?? String(color);
  const slotsOf = (room: RoomView) =>
    deps.mapSlots?.() ?? deps.mapPreview?.(room.settings.world)?.players ?? null;

  function repaint(): void {
    if (shown === null) return;
    const { room, connected } = shown;
    const issues = compatibilityIssues(room.members, room.creator, room.settings.initialSave);
    for (const seat of room.seats) rows.get(seat.player)?.update(room, seat, connected, issues);
  }
  function showPalette(player: number | null): void {
    const focus = player ?? paletteSeat;
    paletteSeat = player;
    repaint();
    if (focus !== null) rows.get(focus)?.chip.focus();
    if (player !== null) rows.get(player)?.palette.scrollIntoView({ block: 'nearest' });
  }

  function seatRow(player: number, civilization: number | null) {
    const colorOptions = {
      label: copy.color,
      name: colorName,
      taken: (seat: number) => formatMessage(lobby.teamColourTaken, { seat: seat + 1 }),
      change: (color: number) => {
        showPalette(null);
        client.setSeat(player, { color });
      },
    };
    const chip = colorChip(colorOptions, player, () => showPalette(paletteSeat === player ? null : player));
    const palette = node('div', 'network-room__palette');
    palette.hidden = true;
    const tribe =
      civilization === null ? null : tribePicker(civilization, (tribe) => client.setSeat(player, { tribe }));
    const vacant = vacantControl(deps, player);
    const menu = memberMenu(deps);
    const take = textButton('main-menu__ghost main-menu__lobby-sit', lobby.sit, () =>
      client.claimSeat(player),
    );
    const name = node('div', 'main-menu__lobby-name');
    /** What the name line shows, rebuilt only when that changes, for the room view repeats. */
    let shownName = '';
    const about = node('span', 'main-menu__lobby-sub');
    const relations = node('span');
    let shownRelations: string | null = null;
    const label = node('div', 'main-menu__lobby-label');
    label.append(name, about, relations);
    const state = node('span', 'network-room__state');
    state.setAttribute('role', 'status');
    let shownState = '';
    const who = node('div', 'network-room__who');
    who.append(vacant.root, state);
    const action = node('div', 'main-menu__lobby-action');
    action.append(take, menu.root);
    const row = node('div', 'main-menu__lobby-row network-room__seat');
    row.setAttribute('role', 'group');
    row.append(chip.root, label, tribe?.root ?? node('span'), who, action, palette);

    function paintPalette(room: RoomView, seat: RoomSeatView, frozen: boolean): void {
      const expanded = paletteSeat === player;
      palette.hidden = !expanded;
      // The strip is rebuilt on every room view, so a focused swatch is found again by its key.
      const focused = document.activeElement;
      const focusKey =
        focused instanceof HTMLElement && palette.contains(focused) ? focused.dataset.focus : undefined;
      palette.replaceChildren();
      if (!expanded) return;
      palette.append(
        colorPalette(
          colorOptions,
          {
            value: seat.color,
            disabled: frozen,
            wearer: (color) =>
              room.seats.find((other) => other.player !== player && other.color === color)?.player,
          },
          player,
        ),
      );
      if (focusKey !== undefined) palette.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`)?.focus();
    }
    function showName(seat: RoomSeatView, member: RoomMemberView | undefined, seatName: string): void {
      const mine = seat.nick === client.nick;
      const key = JSON.stringify([seat.nick, member?.flag, mine, seatName]);
      if (key === shownName) return;
      shownName = key;
      if (seat.nick === null) name.replaceChildren(node('span', 'network-muted', seatName));
      else
        name.replaceChildren(
          nickWithFlag('bdi', 'network-room__nick', seat.nick, member?.flag),
          ...(mine ? [node('span', 'network-badge is-round', copy.you)] : []),
        );
    }
    function showState(text: string, tone: 'ok' | 'warn' | 'muted'): void {
      const key = `${tone} ${text}`;
      if (key === shownState) return;
      shownState = key;
      state.className = `network-room__state network-${tone}`;
      state.textContent = text;
      if (tone === 'ok') withIcon(state, 'check');
    }
    return {
      row,
      chip: chip.root,
      palette,
      dispose(): void {
        menu.dispose();
        row.remove();
      },
      /** Shows the seat's own relation line, rebuilt only when `key`, what it shows, changes; a null
       *  key clears it. */
      showRelations(key: string | null, line: () => HTMLElement): void {
        if (key === shownRelations) return;
        shownRelations = key;
        relations.replaceChildren(...(key === null ? [] : [line()]));
      },
      update(
        room: RoomView,
        seat: RoomSeatView,
        connected: boolean,
        issues: readonly CompatibilityIssue[],
      ): void {
        const permissions = roomPermissions(room, client.nick, connected);
        const lookLocked = !canSetSeatLook(room, seat, client.nick, connected);
        const member = seat.nick === null ? undefined : room.members.find(({ nick }) => nick === seat.nick);
        const slot = slotsOf(room)?.find((slot) => slot.player === player);
        const seatName =
          localizedMapText(slot?.name, currentLocale()) ??
          formatMessage(lobby.playerSlotLabel, { n: player + 1 });
        const saved = savedSeatHint(deps.savedRoster?.() ?? null, player, client.nick);
        row.hidden = slot?.hidden === true;
        showName(seat, member, seatName);
        about.textContent = [
          ...(seat.nick === null ? [] : [seatName]),
          memberLoadText(member),
          ...(saved === null
            ? []
            : [
                saved.recommended ? copy.previousSeat : formatMessage(copy.savedPlayer, { nick: saved.nick }),
              ]),
        ]
          .filter(Boolean)
          .join(' · ');
        row.classList.toggle('is-yours', seat.nick === client.nick);
        row.setAttribute('aria-label', `${copy.seat} ${player + 1}: ${seat.nick ?? seatName}`);
        chip.update({ value: seat.color, disabled: lookLocked, expanded: paletteSeat === player });
        paintPalette(room, seat, lookLocked);
        tribe?.update(seat.tribe ?? civilization ?? 0, lookLocked);
        const now = vacantNow(seat);
        const chooses = now !== null && permissions.canSetupSeats && vacant.offers(seat);
        vacant.root.hidden = !chooses;
        if (chooses) vacant.update(room, seat, false);
        state.hidden = chooses;
        if (now !== null) showState(vacantLabel(now), 'muted');
        else {
          const issue = issues.find(({ nick }) => nick === seat.nick);
          state.title = issue === undefined ? '' : compatibilityIssueText(issue);
          if (member?.connected === false) showState(copy.disconnected, 'warn');
          else if (issue !== undefined)
            showState(
              issue.kind === 'report' ? copy.checking : copy.differs,
              issue.kind === 'report' ? 'muted' : 'warn',
            );
          else if (seat.nick === room.creator) showState(copy.host, 'muted');
          else if (seat.ready) showState(copy.ready, 'ok');
          else showState(copy.notReady, 'muted');
        }
        take.disabled = !canClaimSeat(room, seat, client.nick, connected);
        take.hidden = !seat.claimable || seat.nick !== null;
        menu.update(room, seat.nick === client.nick ? null : seat.nick, player, permissions.interactive);
      },
    };
  }

  /** The order last laid out, so a room view that keeps it moves no row and keeps the focus put. */
  let arranged = '';
  /** Lays the rows out by the map's lineup, its groups titled, and gives each seat its group leaves
   *  unexplained its own relation line. */
  function arrange(room: RoomView, hidden: ReadonlySet<number>): void {
    const slots = slotsOf(room);
    const relations = deps.mapRelations?.() ?? deps.mapPreview?.(room.settings.world)?.relations ?? [];
    const listed = room.seats
      .filter((seat) => !hidden.has(seat.player))
      .map((seat) => ({ player: seat.player, color: seat.color }));
    // A resumed save plays on from its own stances, which the map's start ones no longer describe.
    const lineup =
      slots === null || room.settings.initialSave !== undefined ? null : mapLineup(slots, relations);
    const parts = lineupRoster(
      lineup,
      listed.map((seat) => seat.player),
    ).filter((part) => part.kind === 'title' || rows.has(part.player));
    const placed = new Set(parts.flatMap((part) => (part.kind === 'seat' ? [part.player] : [])));
    const rest = [...rows.keys()].filter((player) => !placed.has(player));
    const order = [...parts.map(partKey), ...rest.map((player) => `s${player}`)].join('|');
    if (order !== arranged) {
      arranged = order;
      const rowOf = (player: number): HTMLElement[] => {
        const row = rows.get(player);
        return row === undefined ? [] : [row.row];
      };
      const focused = document.activeElement;
      root.replaceChildren(
        ...parts.flatMap((part) => (part.kind === 'title' ? [lineupTitle(part)] : rowOf(part.player))),
        ...rest.flatMap(rowOf),
      );
      if (focused instanceof HTMLElement && root.contains(focused)) focused.focus();
    }
    const stance = seatStanceReader(relations);
    const key = [
      order,
      listed.map((seat) => seat.color).join(','),
      relations.map((row) => `${row.a}${row.stance}${row.b}`).join(','),
    ].join(';');
    for (const part of parts) {
      if (part.kind !== 'seat') continue;
      rows
        .get(part.player)
        ?.showRelations(part.ownRelations ? key : null, () => relationLine(part.player, listed, stance));
    }
  }

  return {
    root,
    /** Sets every free seat at once. */
    everyVacant: everyVacant.root,
    /** True when a palette was open and is now closed. */
    closePalette(): boolean {
      if (paletteSeat === null) return false;
      showPalette(null);
      return true;
    },
    update(room: RoomView, connected: boolean): void {
      shown = { room, connected };
      if (room.mapRevision !== mapRevision) {
        mapRevision = room.mapRevision;
        for (const row of rows.values()) row.dispose();
        rows.clear();
        paletteSeat = null;
        arranged = '';
      }
      const present = new Set(room.seats.map((seat) => seat.player));
      for (const [player, row] of rows)
        if (!present.has(player)) {
          row.dispose();
          rows.delete(player);
        }
      for (const seat of room.seats)
        if (!rows.has(seat.player)) rows.set(seat.player, seatRow(seat.player, seatCivilization(seat)));
      repaint();
      const hidden = new Set(slotsOf(room)?.flatMap((slot) => (slot.hidden ? [slot.player] : [])));
      arrange(room, hidden);
      everyVacant.update(room, roomPermissions(room, client.nick, connected).canSetupSeats);
    },
    dispose(): void {
      for (const row of rows.values()) row.dispose();
    },
  };
}

function partKey(part: LineupRosterPart): string {
  return part.kind === 'title' ? `t${part.text}` : `s${part.player}`;
}
