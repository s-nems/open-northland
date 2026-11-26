import type { ChestKind } from '@open-northland/sim';
import { authoredDepositUnits } from '../../../../game/sandbox/map-spawn.js';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { seatInk } from '../../shell/seat-ink.js';
import { type CatalogueEntry, highestLevel, type LevelField } from './catalogue.js';

/** A player a placed wall may belong to: its script number, its lobby colour and its name. */
export interface OwnerChoice {
  readonly seat: number;
  readonly colour: number;
  readonly name: string;
}

/** What the options of the chosen kind read and set. */
export interface PlaceOptionsDeps {
  readonly words: EditorMessages['objects'];
  /** The map's players as they stand now. */
  readonly owners: () => readonly OwnerChoice[];
  /** What a chest of `kind` with contents type `contents` hands out, null for no reward of its own. */
  readonly chestReward: (kind: ChestKind, contents: number) => string | null;
  readonly onLevel: (level: number) => void;
  readonly onOwner: (owner: number | null) => void;
}

export interface PlaceOptions {
  readonly element: HTMLElement;
  /** Show the options of `entry` at `level` and `owner`. */
  show(entry: CatalogueEntry, level: number, owner: number | null): void;
}

/**
 * The options of „Postaw” (UI.md "Options"): „Właściciel” for a kind that can have one, with „niczyje”
 * and one chip per player on the player's colour; the object level under its own word for a kind with
 * more than one; and the line that says how the tool works.
 */
export function createPlaceOptions(deps: PlaceOptionsDeps): PlaceOptions {
  const { words } = deps;
  const root = element('div', 'editor-objects__options');
  const ownerRow = element('div', 'editor-objects__field');
  const ownerLabel = element('span', 'editor-objects__caption');
  write(ownerLabel, words.options.owner);
  const chips = element('div', 'editor-objects__owners');
  chips.setAttribute('role', 'radiogroup');
  chips.setAttribute('aria-label', words.options.owner);
  const noPlayers = element('p', 'editor-note');
  write(noPlayers, words.options.noPlayers);
  ownerRow.append(ownerLabel, chips, noPlayers);
  let ownerChips: HTMLButtonElement[] = [];
  const roving = rovingGrid(chips, (): GridLines => [ownerChips]);

  const levelRow = element('div', 'editor-objects__field');
  const levelLabel = element('span', 'editor-objects__caption');
  const levels = dropdownControl<string>({
    label: '',
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: (id) => deps.onLevel(Number(id)),
  });
  levelRow.append(levelLabel, levels.root);
  const note = element('p', 'editor-note');
  write(note, words.options.note);
  root.append(ownerRow, levelRow, note);

  /** Each chip made so far by the seat it picks, null for „niczyje”: a chip stays while its player does,
   *  so the one the author pressed keeps the keyboard. */
  const chipOf = new Map<number | null, HTMLButtonElement>();
  const chip = (seat: number | null): HTMLButtonElement => {
    const known = chipOf.get(seat);
    if (known !== undefined) return known;
    const control = button('on-button editor-objects__owner');
    control.setAttribute('role', 'radio');
    control.addEventListener('click', () => deps.onOwner(seat));
    chipOf.set(seat, control);
    return control;
  };
  const paintChip = (control: HTMLButtonElement, choice: OwnerChoice | null): void => {
    if (choice === null) {
      write(control, words.options.nobody);
      setTip(control, words.options.nobodyTip);
      return;
    }
    write(control, String(choice.seat));
    setColourVar(control, '--editor-seat', choice.colour);
    setColourVar(control, '--editor-seat-ink', seatInk(choice.colour));
    setTip(control, formatMessage(words.options.ownerTip, { player: choice.seat, name: choice.name }));
  };

  return {
    element: root,
    show(entry, level, owner) {
      const ownable = entry.kind.ownable;
      setHidden(ownerRow, !ownable);
      if (ownable) {
        const owners = deps.owners();
        const choices: readonly (OwnerChoice | null)[] = [null, ...owners];
        ownerChips = choices.map((choice) => {
          const control = chip(choice?.seat ?? null);
          paintChip(control, choice);
          setAttribute(control, 'aria-checked', String((choice?.seat ?? null) === owner));
          return control;
        });
        setChildren(chips, ownerChips);
        setHidden(noPlayers, owners.length > 0);
        roving.rest();
      }
      const field = entry.level;
      setHidden(levelRow, field.kind === 'fixed');
      if (field.kind === 'fixed') return;
      const caption = captionOf(words, field);
      write(levelLabel, caption);
      levels.button.setAttribute('aria-label', caption);
      levels.setEntries(levelChoices(words, entry, field, deps.chestReward));
      levels.setActive(String(level));
    },
  };
}

function captionOf(words: EditorMessages['objects'], field: Exclude<LevelField, { kind: 'fixed' }>): string {
  switch (field.kind) {
    case 'growth':
      return words.options.growth;
    case 'amount':
      return formatMessage(words.options.amount, { good: field.good });
    case 'pile':
      return words.options.pile;
    case 'size':
      return words.options.size;
    case 'chest':
      return words.options.chest;
  }
}

/** The levels a kind offers, from the lowest up, each under its kind's words. */
function levelChoices(
  words: EditorMessages['objects'],
  entry: CatalogueEntry,
  field: Exclude<LevelField, { kind: 'fixed' }>,
  chestReward: PlaceOptionsDeps['chestReward'],
): DropdownChoice<string>[] {
  const highest = highestLevel(entry);
  const { options } = words;
  const labelOf = (level: number): string => {
    switch (field.kind) {
      case 'growth':
        return formatMessage(level === highest ? options.grown : options.growthState, { level, highest });
      case 'amount': {
        const amount = authoredDepositUnits(entry.kind.highest, level, entry.kind.states);
        return formatMessage(options.amountLevel, { level, amount });
      }
      case 'pile':
        return String(level);
      case 'size':
        return formatMessage(options.sizeState, { level, highest });
      case 'chest': {
        const reward = chestReward(field.chest, level);
        return reward === null
          ? formatMessage(options.chestNothing, { contents: level })
          : formatMessage(options.chestReward, { contents: level, reward });
      }
    }
  };
  return Array.from({ length: highest }, (_, at) => ({ id: String(at + 1), label: labelOf(at + 1) }));
}
