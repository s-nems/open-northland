import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { currentLocale, formatMessage, messages, tribeName } from '@open-northland/i18n';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { node } from '../dom.js';
import { colorChip, colorPalette } from '../lobby-controls/color.js';
import { seatRow } from '../lobby-controls/seat.js';
import { tribePicker } from '../lobby-controls/tribe.js';
import type { LobbySlotRow } from './model.js';
import { type RosterState, type VacantChoice, vacantChoices, wearerOf } from './roster-state.js';

interface SeatActions {
  readonly togglePicker: (player: number) => void;
  readonly pickColor: (player: number, color: number) => void;
  readonly setVacant: (player: number, choice: VacantChoice) => void;
  readonly pickTribe: (player: number, tribe: number) => void;
  readonly claim: (player: number) => void;
}

/** The key a choice goes by in a dropdown. */
export const vacantId = ({ mode, difficulty }: VacantChoice): string => `${mode}:${difficulty ?? ''}`;

/** "Computer · Hard", or the mode alone where it has no levels. */
export function vacantLabel({ mode, difficulty }: VacantChoice): string {
  const lobby = messages().mainMenu.lobby;
  const modes: Readonly<Record<VacantChoice['mode'], string>> = {
    'map-ai': lobby.vacantMapAi,
    computer: lobby.vacantComputer,
    idle: lobby.vacantIdle,
    absent: lobby.vacantAbsent,
  };
  return difficulty === undefined ? modes[mode] : `${modes[mode]} · ${lobby.difficulty[difficulty]}`;
}

export function localSeatElements(
  item: MapSelectItem,
  state: RosterState,
  pickerSlot: number | null,
  actions: SeatActions,
) {
  const lobby = messages().mainMenu.lobby;
  const colorName = (color: number): string => messages().animation.playerColors[color] ?? String(color);
  const chipButton = (row: LobbySlotRow): HTMLButtonElement => {
    const chip = colorChip({ label: lobby.teamColour, name: colorName }, row.slot.player, () => {
      actions.togglePicker(row.slot.player);
    });
    chip.update({
      value: row.colorId,
      disabled: item.fixedColors,
      expanded: pickerSlot === row.slot.player,
      lockedNote: lobby.teamColourLocked,
    });
    return chip.root;
  };

  const pickerStrip = (row: LobbySlotRow): HTMLElement =>
    colorPalette(
      {
        label: lobby.teamColour,
        name: colorName,
        taken: (seat) => formatMessage(lobby.teamColourTaken, { seat: seat + 1 }),
        change: (color) => actions.pickColor(row.slot.player, color),
      },
      {
        value: row.colorId,
        disabled: item.fixedColors,
        wearer: (color) => wearerOf(state, row.slot.player, color),
      },
      row.slot.player,
    );

  const seatName = (row: LobbySlotRow): string =>
    localizedMapText(row.slot.name, currentLocale()) ??
    (row.kind === 'open' ? lobby.freeSlot : formatMessage(lobby.playerSlotLabel, { n: row.slot.player + 1 }));

  const controlCell = (row: LobbySlotRow): HTMLElement => {
    const { player } = row.slot;
    if (row.kind === 'yours') return node('div', 'main-menu__lobby-human', messages().networkRoom.you);
    const choices = vacantChoices(row.slot);
    const [only] = choices;
    if (choices.length === 1 && only !== undefined)
      return node('div', 'main-menu__lobby-locked', vacantLabel(only));
    const current: VacantChoice =
      row.difficulty === null
        ? { mode: row.vacantMode }
        : { mode: row.vacantMode, difficulty: row.difficulty };
    const control = dropdownControl({
      // The label stands in for the button's text, so it names the seat and what is chosen.
      label: `${seatName(row)}: ${vacantLabel(current)}`,
      className: 'main-menu__dropdown',
      entries: choices.map((choice) => ({ id: vacantId(choice), label: vacantLabel(choice) })),
      active: vacantId(current),
      onPick: (id) => {
        const choice = choices.find((each) => vacantId(each) === id);
        if (choice !== undefined) actions.setVacant(player, choice);
      },
    });
    control.root.classList.add('main-menu__lobby-control');
    control.button.title = lobby.vacantToggleTitle;
    control.button.dataset.focus = `vacant:${player}`;
    return control.root;
  };

  // A monster seat keeps its people, named on its detail line instead.
  const tribeCell = (row: LobbySlotRow): HTMLElement => {
    if (!row.offersTribe) return document.createElement('div');
    const picker = tribePicker(row.slot.tribeId, (tribe) => actions.pickTribe(row.slot.player, tribe));
    picker.update(row.tribe, false);
    picker.button.dataset.focus = `tribe:${row.slot.player}`;
    return picker.root;
  };

  /** `relations` is the seat's own relation line, for a seat its lineup group leaves unexplained. */
  const slotRow = (row: LobbySlotRow, relations: HTMLElement | null): HTMLElement => {
    const action = document.createElement('div');
    action.className = 'main-menu__lobby-action';
    if (row.kind === 'open') {
      const sit = document.createElement('button');
      sit.type = 'button';
      sit.className = 'main-menu__ghost main-menu__lobby-sit';
      sit.textContent = lobby.sit;
      sit.dataset.focus = `sit:${row.slot.player}`;
      sit.addEventListener('click', () => {
        actions.claim(row.slot.player);
      });
      action.append(sit);
    }

    const seat = seatRow({
      className: 'main-menu__lobby-row',
      labelClass: 'main-menu__lobby-label',
      nameClass: 'main-menu__lobby-name',
      detailClass: 'main-menu__lobby-sub',
      beforeLabel: [chipButton(row)],
      ...(relations === null ? {} : { note: relations }),
      controls: [tribeCell(row), controlCell(row), action],
    });
    // The control cell says who plays the seat; only a monster seat's people get a detail line.
    seat.update(seatName(row), row.offersTribe ? '' : tribeName(row.tribe), row.kind === 'yours');
    seat.root.classList.toggle('is-scenario', row.kind === 'scenario');
    return seat.root;
  };

  return { row: slotRow, picker: pickerStrip };
}
