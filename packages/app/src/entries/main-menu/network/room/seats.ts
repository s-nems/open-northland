import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapSelectPeople } from '@open-northland/content/map-source/listing';
import { currentLocale, formatMessage, messages } from '@open-northland/i18n';
import type { PlayerFlag, RoomSeatView, RoomView, VacantSeatMode } from '@open-northland/net-protocol';
import { components } from '@open-northland/sim';
import { memberLoadText } from '../../../../view/net/member-load.js';
import { node } from '../../dom.js';
import { mapLineup, seatStanceReader } from '../../lineup/model.js';
import { type LineupRosterPart, lineupRoster, lineupTitle, relationLine } from '../../lineup/view.js';
import { colorChip, colorPalette } from '../../lobby-controls/color.js';
import { seatModeControl } from '../../lobby-controls/seat-mode.js';
import { lobbyPeopleName, tribePicker } from '../../lobby-controls/tribe.js';
import { flagBadge } from '../flags/catalog.js';
import { banMemberControl } from './ban-member.js';
import { button, selectControl } from './controls.js';
import {
  canClaimSeat,
  canSetSeatDifficulty,
  canSetSeatLook,
  roomPermissions,
  savedSeatHint,
  seatCivilization,
} from './model.js';
import { moveMemberControl } from './move-member.js';
import type { NetworkRoomDeps } from './types.js';

const { COMPUTER_DIFFICULTIES } = components;

const ROOM_VACANT_ORDER: readonly VacantSeatMode[] = ['map-ai', 'computer', 'idle', 'absent'];

export function roomSeats(deps: NetworkRoomDeps) {
  const { client, copy } = deps;
  const root = node('section', 'network-room__seats');
  const header = node('div', 'network-room__seat-head');
  header.setAttribute('aria-hidden', 'true');
  header.append(
    ...[
      copy.human,
      copy.color,
      copy.seatMode,
      messages().mainMenu.lobby.difficultyHeader,
      messages().mainMenu.lobby.tribe,
    ].map((label) => node('span', '', label)),
  );
  const difficultyHeading = header.children.item(3);
  root.append(header);
  const rows = new Map<number, ReturnType<typeof seatRow>>();
  let shown: {
    readonly room: RoomView;
    readonly connected: boolean;
    readonly peoples: readonly MapSelectPeople[];
  } | null = null;
  let peoplesKey = '';
  /** The seat whose colour palette is open; one at a time, like the local lobby. */
  let paletteSeat: number | null = null;
  const colorName = (color: number): string => messages().animation.playerColors[color] ?? String(color);
  function repaint(): void {
    if (shown === null) return;
    for (const seat of shown.room.seats)
      rows.get(seat.player)?.update(shown.room, seat, shown.connected, shown.peoples);
  }
  function showPalette(player: number | null): void {
    const focus = player ?? paletteSeat;
    paletteSeat = player;
    repaint();
    if (focus !== null) rows.get(focus)?.chip.focus();
    if (player !== null) rows.get(player)?.palette.scrollIntoView({ block: 'nearest' });
  }
  function seatTribe(player: number, authored: number, peoples: readonly MapSelectPeople[]) {
    const picker = tribePicker(
      authored,
      (tribe) => client.setSeat(player, { tribe }),
      'network-room__field',
      peoples,
    );
    return {
      root: picker.root,
      update: (seat: RoomSeatView, disabled: boolean) => picker.update(seat.tribe ?? authored, disabled),
    };
  }
  function seatRow(
    player: number,
    offers: readonly VacantSeatMode[],
    resumed: boolean,
    civilization: number | null,
    peoples: readonly MapSelectPeople[],
  ) {
    const colorOptions = {
      label: copy.color,
      name: colorName,
      taken: (seat: number) => formatMessage(messages().mainMenu.lobby.teamColourTaken, { seat: seat + 1 }),
      change: (color: number) => {
        showPalette(null);
        client.setSeat(player, { color });
      },
    };
    const chip = colorChip(colorOptions, player, () => showPalette(paletteSeat === player ? null : player));
    const color = node('div', 'network-room__field');
    color.append(node('span', '', copy.color), chip.root);
    const palette = node('div', 'network-room__palette');
    palette.hidden = true;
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
    const mode = seatModeControl(
      {
        fieldClassName: 'network-room__field',
        label: copy.seatMode,
        choices: [
          ...ROOM_VACANT_ORDER.filter((mode) => offers.includes(mode)).map((mode) => ({
            id: mode,
            label: copy[mode],
            // A resumed save's world is already built, so there is nothing left to take off the map.
            disabled: mode === 'absent' && resumed,
          })),
          { id: 'human', label: copy.human, disabled: true },
        ],
        change: (mode) => {
          if (mode !== 'human') client.setSeat(player, { mode });
        },
      },
      'select',
    );
    const tribe = civilization === null ? null : seatTribe(player, civilization, peoples);
    const levels = messages().mainMenu.lobby.difficulty;
    const difficulty = selectControl(
      messages().mainMenu.lobby.difficultyHeader,
      COMPUTER_DIFFICULTIES.map((id) => [id, levels[id]] as const),
      (value) => {
        const level = COMPUTER_DIFFICULTIES.find((id) => id === value);
        if (level !== undefined) client.setSeat(player, { difficulty: level });
      },
    );
    difficulty.root.classList.add('network-room__difficulty');
    const take = button(copy.takeSeat, () => client.claimSeat(player));
    take.classList.add('network-room__claim');
    const move = moveMemberControl(deps);
    const ban = banMemberControl(deps);
    const row = node('div', 'network-room__seat');
    row.setAttribute('role', 'group');
    row.tabIndex = -1;
    const identity = node('div', 'network-room__seat-identity');
    const nameLine = node('div', 'network-room__seat-name-line');
    const name = node('strong', 'network-room__seat-name');
    const yours = node('span', 'network-room__badge network-room__badge--you', copy.you);
    const host = node('span', 'network-room__badge', copy.host);
    const faction = node('span', 'network-room__faction');
    const relations = node('span', 'network-room__relations');
    let shownRelations: string | null = null;
    const detail = node('span', 'network-room__muted');
    const readiness = node('span', 'network-room__readiness');
    // Holds the occupant's flag; replaced only when the flag changes, as the room view repeats.
    const flagSlot = node('span', 'network-room__seat-flag');
    let shownFlag: PlayerFlag | undefined;
    nameLine.append(flagSlot, name, yours, host, detail);
    const identityText = node('div', 'network-room__seat-description');
    identityText.append(nameLine, faction, relations);
    identity.append(identityText, take, move.root, ban.root);
    const human = node('span', 'network-room__human', copy.human);
    human.append(readiness);
    row.append(
      identity,
      color,
      mode.root,
      human,
      difficulty.root,
      ...(tribe === null ? [] : [tribe.root]),
      palette,
    );
    return {
      row,
      chip: chip.root,
      palette,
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
        peoples: readonly MapSelectPeople[],
      ): void {
        const permissions = roomPermissions(room, client.nick, connected);
        const lookLocked = !canSetSeatLook(room, seat, client.nick, connected);
        const member = room.members.find((member) => member.nick === seat.nick);
        const status =
          member?.connected === false
            ? copy.disconnected
            : seat.nick === null
              ? ''
              : seat.ready
                ? copy.ready
                : copy.notReady;
        const saved = savedSeatHint(deps.savedRoster?.() ?? null, player, client.nick);
        const details = [`${copy.seat} ${player + 1}`, memberLoadText(member)];
        if (saved !== null) {
          details.push(formatMessage(copy.savedPlayer, { nick: saved.nick }));
          if (saved.recommended) details.push(copy.previousSeat);
        }
        const mine = seat.nick === client.nick;
        const flag = seat.nick === null ? undefined : member?.flag;
        if (flag !== shownFlag) {
          shownFlag = flag;
          const badge = flagBadge(flag);
          flagSlot.replaceChildren(...(badge === null ? [] : [badge]));
        }
        name.textContent =
          seat.nick ??
          (seat.mode === 'map-ai'
            ? copy['map-ai']
            : seat.mode === 'computer'
              ? copy.computer
              : seat.mode === 'absent'
                ? copy.absentSeat
                : copy.empty);
        const slots = deps.mapSlots?.() ?? deps.mapPreview?.(room.settings.world)?.players;
        const slot = slots?.find((slot) => slot.player === player);
        row.hidden = slot?.hidden === true;
        faction.textContent =
          localizedMapText(slot?.name, currentLocale()) ??
          (civilization === null ? '' : lobbyPeopleName(seat.tribe ?? civilization, peoples));
        faction.hidden = faction.textContent === '';
        yours.hidden = !mine;
        host.hidden = seat.nick !== room.creator;
        detail.textContent = details.filter(Boolean).join(' · ');
        readiness.textContent = status;
        readiness.hidden = status === '';
        readiness.classList.toggle('is-ready', seat.ready && member?.connected === true);
        row.classList.toggle('is-yours', mine);
        row.classList.toggle('is-occupied', seat.nick !== null);
        row.setAttribute(
          'aria-label',
          `${copy.seat} ${player + 1}: ${name.textContent}${mine ? ` · ${copy.you}` : ''}`,
        );
        take.textContent = permissions.self?.seat == null ? copy.takeSeat : copy.changeSeat;
        mode.root.hidden = seat.nick !== null;
        human.hidden = seat.nick === null;
        chip.update({ value: seat.color, disabled: lookLocked, expanded: paletteSeat === player });
        paintPalette(room, seat, lookLocked);
        mode.update(seat.mode, !permissions.creator || seat.nick !== null);
        tribe?.update(seat, lookLocked);
        // Only a seat the computer plays takes a level.
        difficulty.root.classList.toggle(
          'is-unused',
          seat.difficulty === undefined || (seat.mode !== 'computer' && seat.mode !== 'map-ai'),
        );
        if (seat.difficulty !== undefined)
          difficulty.update(seat.difficulty, !canSetSeatDifficulty(room, client.nick, connected));
        take.disabled = !canClaimSeat(room, seat, client.nick, connected);
        take.hidden = !seat.claimable || seat.nick !== null;
        move.update(room, seat.nick, player, permissions.interactive);
        ban.update(room, seat.nick, permissions.interactive);
      },
    };
  }
  /** The order last laid out, so a room view that keeps it moves no row and keeps the focus put. */
  let arranged = '';
  /** Lays the rows out by the map's lineup, its groups titled, and gives each seat its group leaves
   *  unexplained its own relation line. */
  function arrange(room: RoomView): void {
    const world = room.settings.world;
    const slots = deps.mapSlots?.() ?? deps.mapPreview?.(world)?.players ?? null;
    const relations = deps.mapRelations?.() ?? deps.mapPreview?.(world)?.relations ?? [];
    const hidden = new Set(slots?.filter((slot) => slot.hidden).map((slot) => slot.player));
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
        header,
        ...parts.flatMap((part) =>
          part.kind === 'title' ? [lineupTitle(part, 'network-room__group')] : rowOf(part.player),
        ),
        ...rest.flatMap(rowOf),
      );
      if (focused instanceof HTMLElement && root.contains(focused)) focused.focus();
    }
    const stance = seatStanceReader(relations);
    const shown = [
      order,
      listed.map((seat) => seat.color).join(','),
      relations.map((row) => `${row.a}${row.stance}${row.b}`).join(','),
    ].join(';');
    for (const part of parts) {
      if (part.kind !== 'seat') continue;
      rows
        .get(part.player)
        ?.showRelations(part.ownRelations ? shown : null, () => relationLine(part.player, listed, stance));
    }
  }

  return {
    root,
    /** True when a palette was open and is now closed. */
    closePalette(): boolean {
      if (paletteSeat === null) return false;
      showPalette(null);
      return true;
    },
    update(room: RoomView, connected: boolean, peoples: readonly MapSelectPeople[] = []): void {
      shown = { room, connected, peoples };
      const nextPeoplesKey = JSON.stringify(
        peoples.map((people) => [people.typeId, people.name, people.icon]),
      );
      if (nextPeoplesKey !== peoplesKey) {
        peoplesKey = nextPeoplesKey;
        for (const row of rows.values()) row.row.remove();
        rows.clear();
        arranged = '';
      }
      const hasDifficulty = room.seats.some(
        (seat) => (seat.mode === 'computer' || seat.mode === 'map-ai') && seat.difficulty !== undefined,
      );
      root.classList.toggle('has-difficulty', hasDifficulty);
      if (difficultyHeading instanceof HTMLElement) difficultyHeading.hidden = !hasDifficulty;
      const present = new Set(room.seats.map((seat) => seat.player));
      for (const [player, row] of rows)
        if (!present.has(player)) {
          row.row.remove();
          rows.delete(player);
        }
      for (const seat of room.seats) {
        let row = rows.get(seat.player);
        if (row === undefined) {
          row = seatRow(
            seat.player,
            seat.offers,
            room.settings.initialSave !== undefined,
            seatCivilization(
              seat,
              peoples.map((people) => people.typeId),
            ),
            peoples,
          );
          rows.set(seat.player, row);
        }
        row.update(room, seat, connected, peoples);
      }
      arrange(room);
    },
  };
}

function partKey(part: LineupRosterPart): string {
  return part.kind === 'title' ? `t${part.text}` : `s${part.player}`;
}
