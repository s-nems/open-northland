import { HERD_SIZE, SHOAL_FISH } from '@open-northland/editor/objects';
import type { ChestKind } from '@open-northland/sim';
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
import { type DropdownEntry, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { findsWords } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createNumberField } from '../../controls/number-field.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { createSearchField } from '../../shell/search-field.js';
import { seatInk } from '../../shell/seat-ink.js';
import { depositUnits } from './amounts.js';
import { type CatalogueEntry, type LandscapeEntry, type LevelField, objectSearchWords } from './catalogue.js';

/** A player a placed wall or unit may belong to: its script number, its lobby colour, its name, whether
 *  it is closed, which no unit is given to, and whether it has a start, which only an open player is
 *  offered to place. */
export interface OwnerChoice {
  readonly seat: number;
  readonly colour: number;
  readonly name: string;
  readonly closed: boolean;
  readonly withoutStart: boolean;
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
  /** The ways to Gracze a unit's owner offers: „Postaw start” of a player without a start and the stage
   *  itself; the properties of a placed object offer none. */
  readonly starts?: {
    /** Open the Players stage with `seat`'s start armed. */
    readonly placeStart: (seat: number) => void;
    /** Open the Players stage. */
    readonly openPlayers: () => void;
  };
}

export interface PlaceOptions {
  readonly element: HTMLElement;
  /** Show the options of `entry` at `level` and `owner`, and with `placing` the line that says how
   *  „Postaw” works. */
  show(entry: CatalogueEntry, level: number, owner: number | null, placing: boolean): void;
}

/** A level the field offers: its value, its words, and whether it belongs to the chest types without a
 *  reward of their own. */
interface LevelChoice {
  readonly level: number;
  readonly label: string;
  readonly unrewarded: boolean;
}

/**
 * The options of „Postaw” (UI.md "Options"): „Właściciel” for a kind that can have one, with „niczyje”
 * and one chip per player on the player's colour; the object level under its own word for a kind with
 * more than one, a chest's contents with a search and the types without a reward of their own apart;
 * a herd's size and a shoal's fish, typed; and the line that says how the tool works. The properties of
 * a selected object show the same fields without that line.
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
  // For a unit: who has no start yet, each with the way to place one, or that there is nobody to own it.
  const starts = element('div', 'editor-objects__starts');
  ownerRow.append(ownerLabel, chips, noPlayers, starts);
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
  const chestSearch = createSearchField(
    {
      placeholder: words.options.chestSearch,
      label: words.options.chestSearchLabel,
      tip: words.options.chestSearchTip,
    },
    'editor-objects__chest-search',
    () => showLevels(),
  );
  // How many contents the chest search leaves, as the author types.
  const chestCount = element('span', 'editor-objects__chest-count');
  chestCount.setAttribute('aria-live', 'polite');
  levelRow.append(levelLabel, chestSearch.element, chestCount, levels.root);
  // A herd's size and a shoal's fish, typed: each a field of its own, as their ranges differ.
  const countRow = (
    caption: string,
    tip: string,
    range: typeof HERD_SIZE | typeof SHOAL_FISH,
    refusal: string,
  ) => {
    const row = element('label', 'editor-objects__field');
    const label = element('span', 'editor-objects__caption');
    write(label, caption);
    const field = createNumberField(caption, tip, range, refusal, (count) => deps.onLevel(count));
    row.append(label, field.input, field.note);
    return { row, field };
  };
  const herd = countRow(
    words.options.herdSize,
    formatMessage(words.options.herdSizeTip, { least: HERD_SIZE.least, most: HERD_SIZE.most }),
    HERD_SIZE,
    formatMessage(words.options.herdSizeRefused, { least: HERD_SIZE.least, most: HERD_SIZE.most }),
  );
  const shoal = countRow(
    words.options.amount,
    formatMessage(words.options.shoalFishTip, { least: SHOAL_FISH.least, most: SHOAL_FISH.most }),
    SHOAL_FISH,
    formatMessage(words.options.shoalFishRefused, { least: SHOAL_FISH.least, most: SHOAL_FISH.most }),
  );
  const note = element('p', 'editor-note');
  root.append(ownerRow, levelRow, herd.row, shoal.row, note);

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
  const paintChip = (control: HTMLButtonElement, choice: OwnerChoice | null): void =>
    paintOwnerChip(words, control, choice);

  /** The levels of the kind shown and the one chosen, which a chest's search narrows. */
  let shown: {
    readonly entry: LandscapeEntry;
    readonly choices: readonly LevelChoice[];
    readonly level: number;
  } | null = null;
  const showLevels = (): void => {
    if (shown === null) return;
    const query = shown.entry.level.kind === 'chest' ? objectSearchWords(chestSearch.input.value) : [];
    const matching = shown.choices.filter((choice) => findsWords(choice.label, query));
    chestCount.hidden = query.length === 0;
    write(
      chestCount,
      formatMessage(words.options.chestMatches, { count: matching.length, total: shown.choices.length }),
    );
    const entry = (choice: LevelChoice) => ({
      id: String(choice.level),
      label: choice.label,
      ...(choice.unrewarded
        ? { short: formatMessage(words.options.chestNothing, { contents: choice.level }) }
        : {}),
    });
    const rewarded = matching.filter((choice) => !choice.unrewarded).map(entry);
    const unrewarded = matching.filter((choice) => choice.unrewarded).map(entry);
    const entries: DropdownEntry<string>[] =
      unrewarded.length === 0
        ? rewarded
        : [...rewarded, { group: words.options.chestGroupNothing, choices: unrewarded }];
    levels.setEntries(entries);
    levels.setActive(String(shown.level));
  };
  /** „gracz 3 (Kupcy z południa) nie ma startu. Postaw start” for the chosen player while it has none, or
   *  with no player at all the line that leads to the Players stage (UI.md "Options"). One line, so the
   *  options keep their room beside a roster of many players without a start. */
  function startLines(owners: readonly OwnerChoice[], chosen: number | null): HTMLElement[] {
    const { starts } = deps;
    if (starts === undefined) return [];
    const line = (text: string, label: string, run: () => void): HTMLElement => {
      const note = element('p', 'editor-note');
      write(note, `${text} `);
      const link = button('editor-objects__link');
      write(link, label);
      link.addEventListener('click', run);
      note.append(link);
      return note;
    };
    if (owners.length === 0)
      return [line(words.options.noPlayersUnit, words.options.openPlayers, starts.openPlayers)];
    return owners
      .filter((owner) => owner.withoutStart && owner.seat === chosen)
      .map((owner) =>
        line(
          formatMessage(words.options.noStart, { player: owner.seat, name: owner.name }),
          words.options.placeStart,
          () => starts.placeStart(owner.seat),
        ),
      );
  }

  return {
    element: root,
    show(entry, level, owner, placing) {
      write(note, words.options.note);
      setHidden(note, !placing);
      // Single placing puts one animal; a herd's size is the brush's.
      setHidden(herd.row, entry.thing !== 'herd' || placing);
      setHidden(shoal.row, entry.thing !== 'shoal');
      if (entry.thing === 'herd') herd.field.show(level);
      if (entry.thing === 'shoal') shoal.field.show(level);
      const unit = entry.thing === 'owned';
      const ownable = (entry.thing === 'landscape' && entry.kind.ownable) || unit;
      setHidden(ownerRow, !ownable);
      if (ownable) {
        // A unit always has an owner, never a closed player, which the match leaves out; a wall or a gate
        // may stay „niczyje”.
        const owners = deps.owners().filter((owner) => !unit || !owner.closed);
        const choices: readonly (OwnerChoice | null)[] = unit ? owners : [null, ...owners];
        ownerChips = choices.map((choice) => {
          const control = chip(choice?.seat ?? null);
          paintChip(control, choice);
          setAttribute(control, 'aria-checked', String((choice?.seat ?? null) === owner));
          return control;
        });
        setChildren(chips, ownerChips);
        setHidden(noPlayers, owners.length > 0 || unit);
        setChildren(starts, unit ? startLines(owners, owner) : []);
        roving.rest();
      }
      const field: LevelField = entry.thing === 'landscape' ? entry.level : { kind: 'fixed' };
      setHidden(levelRow, field.kind === 'fixed');
      setHidden(chestSearch.element, field.kind !== 'chest');
      if (field.kind === 'fixed') {
        shown = null;
        chestSearch.input.value = '';
        return;
      }
      const caption = captionOf(words, field);
      write(levelLabel, caption);
      levels.button.setAttribute('aria-label', caption);
      // Another kind starts with the whole list.
      if (shown?.entry !== entry) chestSearch.input.value = '';
      if (entry.thing !== 'landscape') return;
      shown = { entry, choices: levelChoices(words, entry, field, deps.chestReward), level };
      showLevels();
    },
  };
}

/** Paint an owner's chip: the player's script number on its colour, its name in the tooltip; „niczyje”
 *  for null. */
export function paintOwnerChip(
  words: EditorMessages['objects'],
  control: HTMLButtonElement,
  choice: OwnerChoice | null,
): void {
  if (choice === null) {
    write(control, words.options.nobody);
    setTip(control, words.options.nobodyTip);
    return;
  }
  write(control, String(choice.seat));
  setColourVar(control, '--editor-seat', choice.colour);
  setColourVar(control, '--editor-seat-ink', seatInk(choice.colour));
  setTip(control, formatMessage(words.options.ownerTip, { player: choice.seat, name: choice.name }));
}

function captionOf(words: EditorMessages['objects'], field: Exclude<LevelField, { kind: 'fixed' }>): string {
  switch (field.kind) {
    case 'growth':
      return words.options.growth;
    case 'amount':
      return words.options.amount;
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
  entry: LandscapeEntry,
  field: Exclude<LevelField, { kind: 'fixed' }>,
  chestReward: PlaceOptionsDeps['chestReward'],
): LevelChoice[] {
  const highest = entry.kind.highest;
  const { options } = words;
  const choiceOf = (level: number): LevelChoice => {
    const plain = (label: string): LevelChoice => ({ level, label, unrewarded: false });
    switch (field.kind) {
      case 'growth':
        return plain(
          formatMessage(level === highest ? options.grown : options.growthState, { level, highest }),
        );
      case 'amount':
        return plain(
          formatMessage(options.amountLevel, { amount: depositUnits(entry.kind, level), good: field.good }),
        );
      case 'pile':
        return plain(String(level));
      case 'size':
        return plain(formatMessage(options.sizeState, { level, highest }));
      case 'chest': {
        const reward = chestReward(field.chest, level);
        return reward === null
          ? { level, label: String(level), unrewarded: true }
          : plain(formatMessage(options.chestReward, { contents: level, reward }));
      }
    }
  };
  return Array.from({ length: highest }, (_, at) => choiceOf(at + 1));
}
