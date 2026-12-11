import type { ChestKind } from '@open-northland/data';
import {
  CONDITION_PCT,
  conditionLevel,
  conditionPct,
  HERD_SIZE,
  SHOAL_FISH,
} from '@open-northland/editor/objects';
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
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';
import { noteLine } from '../../../controls/note.js';
import { createNumberField } from '../../../controls/number-field.js';
import { createSearchField } from '../../../controls/search-field.js';
import { findsWords } from '../../../controls/search-words.js';
import { switchRow } from '../../../controls/tool-card/rows.js';
import { seatInk } from '../../../shell/seat-ink.js';
import { depositUnits } from '../amounts.js';
import {
  type CatalogueEntry,
  CHEST_NUMBERS,
  type LandscapeEntry,
  type LevelField,
  objectSearchWords,
} from '../catalogue/entries.js';
import type { PlaceMode } from '../tools/keys.js';
import { type ChestRewardName, chestChoices } from './chest-choices.js';

/** A player a placed wall or unit may belong to: its script number, its lobby colour, its name, whether
 *  it is closed, which no unit is given to, and whether it owns no unit, which only an open player is
 *  offered a start for. */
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
  /** What a chest of `kind` with contents type `contents` hands out, null for nothing. */
  readonly chestReward: (kind: ChestKind, contents: number) => ChestRewardName | null;
  readonly onLevel: (level: number) => void;
  /** The author chose „Losowo” of the level, which only placing offers. */
  readonly onRandomLevel?: () => void;
  readonly onOwner: (owner: number | null) => void;
  /** The author switched „Nieskończone złoże” on a deposit kind. */
  readonly onInfinite?: (on: boolean) => void;
  /** The ways to Gracze a unit's owner offers: „Postaw start” of a player without units and the stage
   *  itself; the properties of a placed object offer none. */
  readonly starts?: {
    /** Open the Players stage with `seat`'s start armed. */
    readonly placeStart: (seat: number) => void;
    /** Open the Players stage. */
    readonly openPlayers: () => void;
  };
}

/** How the options of a kind stand. */
export interface KindOptionsView {
  readonly level: number;
  readonly owner: number | null;
  /** The way „Postaw” places the kind, null for the properties of a placed object: a click places one
   *  animal of a herd, and a stroke sows no infinite deposit, which the options say. */
  readonly placing: PlaceMode | null;
  /** A deposit's „Nieskończone złoże”. */
  readonly infinite: boolean;
  /** „Losowo” of the level, chosen or not; null where it is not offered. */
  readonly random: boolean | null;
}

export interface PlaceOptions {
  /** The kind's own properties; hidden while none of them shows. */
  readonly element: HTMLElement;
  /** The owner's row, which stands in `element` until a caller lays it elsewhere; `show` hides it as
   *  there. */
  readonly owner: HTMLElement;
  /** Show the options of `entry` as `view` says. */
  show(entry: CatalogueEntry, view: KindOptionsView): void;
  /** Show only „Nieskończone złoże” for a set of deposits, as `placing` takes it. */
  showInfiniteOnly(infinite: boolean, placing: PlaceMode): void;
}

/** The keys of the options' controls, which the keyboard finds again once the options are drawn anew. */
export const OPTION_KEYS = {
  owner: 'objects.owner',
  level: 'objects.level',
  condition: 'objects.condition',
  infinite: 'objects.infinite',
  herd: 'objects.herd',
  shoal: 'objects.shoal',
} as const;
/** The level list's entry of „Losowo”, beside the levels' numbers. */
const RANDOM_LEVEL = 'random';

/** A level the field offers: its value, its words, and the heading it is listed under, if any. */
interface LevelChoice {
  readonly level: number;
  readonly label: string;
  readonly group: string | null;
}

/**
 * The options of „Postaw”: „Właściciel” for a kind that can have one, with „niczyje” („dzikie” for a herd)
 * and one chip per player on the player's colour; the object level under its own word for a kind with
 * more than one, a chest's contents by reward with a search, and what an empty chest means;
 * a wall's or a gate's condition in percent, a herd's size and a shoal's fish, typed. The properties of a
 * selected object show the same fields.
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
  chips.setAttribute(KEY_ATTRIBUTE, OPTION_KEYS.owner);
  const noPlayers = noteLine(words.options.noPlayers);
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
    onPick: (id) => (id === RANDOM_LEVEL ? deps.onRandomLevel?.() : deps.onLevel(Number(id))),
  });
  levels.button.setAttribute(KEY_ATTRIBUTE, OPTION_KEYS.level);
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
  // Under an empty chest: that its rule pays.
  const chestEmpty = element('p', 'editor-note editor-objects__chest-empty');
  write(chestEmpty, words.options.chestEmptyNote);
  levelRow.append(levelLabel, chestSearch.element, chestCount, levels.root, chestEmpty);
  // A herd's size and a shoal's fish, typed: each a field of its own, as their ranges differ.
  const countRow = (
    caption: string,
    tip: string,
    range: typeof HERD_SIZE | typeof SHOAL_FISH,
    refusal: string,
    key: string,
  ) => {
    const row = element('label', 'editor-objects__field');
    const label = element('span', 'editor-objects__caption');
    write(label, caption);
    const field = createNumberField(caption, tip, range, refusal, (count) => deps.onLevel(count));
    field.input.setAttribute(KEY_ATTRIBUTE, key);
    row.append(label, field.input, field.note);
    return { row, field };
  };
  const herd = countRow(
    words.options.herdSize,
    formatMessage(words.options.herdSizeTip, { least: HERD_SIZE.least, most: HERD_SIZE.most }),
    HERD_SIZE,
    formatMessage(words.options.herdSizeRefused, { least: HERD_SIZE.least, most: HERD_SIZE.most }),
    OPTION_KEYS.herd,
  );
  // Placing singly, a click puts one animal: the line says where the herd's size went.
  const herdSingle = noteLine(words.card.herdSingle);
  const shoal = countRow(
    words.options.shoalFish,
    formatMessage(words.options.shoalFishTip, { least: SHOAL_FISH.least, most: SHOAL_FISH.most }),
    SHOAL_FISH,
    formatMessage(words.options.shoalFishRefused, { least: SHOAL_FISH.least, most: SHOAL_FISH.most }),
    OPTION_KEYS.shoal,
  );
  // A wall's or a gate's condition, typed in percent and told as its kind's level.
  let conditionOf: LandscapeEntry | null = null;
  const condition = (() => {
    const row = element('label', 'editor-objects__field');
    const label = element('span', 'editor-objects__caption');
    write(label, words.options.condition);
    const field = createNumberField(
      words.options.condition,
      words.options.conditionTip,
      CONDITION_PCT,
      formatMessage(words.options.conditionRefused, CONDITION_PCT),
      (pct) => {
        if (conditionOf !== null) deps.onLevel(conditionLevel(conditionOf.kind, pct));
      },
    );
    field.input.setAttribute(KEY_ATTRIBUTE, OPTION_KEYS.condition);
    row.append(label, field.input, field.note);
    return { row, field };
  })();
  const infiniteSwitch = switchRow(
    words.options.infinite,
    words.options.infiniteTip,
    OPTION_KEYS.infinite,
    (on) => deps.onInfinite?.(on),
  );
  setHidden(infiniteSwitch.row, true);
  // The switch stands over the amount it hides, so a press leaves it under the pointer.
  root.append(ownerRow, infiniteSwitch.row, levelRow, condition.row, herd.row, herdSingle, shoal.row);
  /** „Nieskończone złoże” as it stands; a stroke sows none, so the brush shows it off and says why. */
  const showInfinite = (infinite: boolean, placing: PlaceMode | null): void => {
    const brushing = placing === 'brush';
    setHidden(infiniteSwitch.row, false);
    infiniteSwitch.control.update(infinite && !brushing, !brushing);
    infiniteSwitch.hint(brushing ? words.card.singleOnly : null);
  };
  /** The block leaves while none of its rows shows, so the group that holds it knows it is empty. */
  const settle = (): void => {
    setHidden(root, ![...root.children].some((row) => row instanceof HTMLElement && !row.hidden));
  };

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

  /** The levels of the kind shown and the one chosen, which a chest's search narrows, and „Losowo” where
   *  it is offered. */
  let shown: {
    readonly entry: LandscapeEntry;
    readonly choices: readonly LevelChoice[];
    readonly level: number;
    readonly random: boolean | null;
  } | null = null;
  const showLevels = (): void => {
    if (shown === null) return;
    const query = shown.entry.level.kind === 'chest' ? objectSearchWords(chestSearch.input.value) : [];
    const matching = shown.choices.filter((choice) =>
      findsWords(choice.group === null ? choice.label : `${choice.label}\n${choice.group}`, query),
    );
    chestCount.hidden = query.length === 0;
    write(
      chestCount,
      formatMessage(words.options.chestMatches, { count: matching.length, total: shown.choices.length }),
    );
    const entry = (choice: LevelChoice) => ({ id: String(choice.level), label: choice.label });
    const entries: DropdownEntry<string>[] = [];
    for (const choice of matching) {
      const last = entries.at(-1);
      if (choice.group === null) entries.push(entry(choice));
      else if (last !== undefined && 'group' in last && last.group === choice.group)
        entries[entries.length - 1] = { group: last.group, choices: [...last.choices, entry(choice)] };
      else entries.push({ group: choice.group, choices: [entry(choice)] });
    }
    if (shown.random !== null) entries.push({ id: RANDOM_LEVEL, label: words.options.randomLevel });
    levels.setEntries(entries);
    levels.setActive(shown.random === true ? RANDOM_LEVEL : String(shown.level));
    const held = shown.choices.find((choice) => choice.level === shown?.level);
    setHidden(chestEmpty, shown.entry.level.kind !== 'chest' || held === undefined || held.group !== null);
  };
  /** „gracz 3 (Kupcy z południa) nie ma startu. Postaw start” for the chosen player while it owns no unit, or
   *  with no player at all the line that leads to the Players stage. One line, so the
   *  options keep their room beside a roster of many players without a start. */
  function startLines(owners: readonly OwnerChoice[], chosen: number | null): HTMLElement[] {
    const { starts } = deps;
    if (starts === undefined) return [];
    const line = (text: string, label: string, run: () => void): HTMLElement => {
      const note = noteLine(`${text} `);
      const link = button('editor-link');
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
    owner: ownerRow,
    showInfiniteOnly(infinite, placing) {
      setHidden(herd.row, true);
      setHidden(herdSingle, true);
      setHidden(shoal.row, true);
      setHidden(ownerRow, true);
      conditionOf = null;
      setHidden(condition.row, true);
      setHidden(levelRow, true);
      setHidden(chestSearch.element, true);
      setHidden(chestEmpty, true);
      shown = null;
      chestSearch.input.value = '';
      showInfinite(infinite, placing);
      settle();
    },
    show(entry, { level, owner, placing, infinite, random }) {
      // Single placing puts one animal; a herd's size is the brush's.
      const oneAnimal = entry.thing === 'herd' && placing === 'single';
      setHidden(herd.row, entry.thing !== 'herd' || oneAnimal);
      setHidden(herdSingle, !oneAnimal);
      setHidden(shoal.row, entry.thing !== 'shoal');
      if (entry.thing === 'herd') herd.field.show(level);
      if (entry.thing === 'shoal') shoal.field.show(level);
      const unit = entry.thing === 'owned';
      const animals = entry.thing === 'herd';
      const ownable = (entry.thing === 'landscape' && entry.kind.ownable) || unit || animals;
      setHidden(ownerRow, !ownable);
      if (ownable) {
        // A unit always has an owner, never a closed player, which the match leaves out; a wall or a gate
        // may stay „niczyje”, and a herd wild.
        const owners = deps.owners().filter((owner) => !(unit || animals) || !owner.closed);
        const choices: readonly (OwnerChoice | null)[] = unit ? owners : [null, ...owners];
        ownerChips = choices.map((choice) => {
          const control = chip(choice?.seat ?? null);
          paintChip(control, choice);
          if (choice === null && animals) {
            write(control, words.options.wildAnimal);
            setTip(control, words.options.wildAnimalTip);
          }
          setAttribute(control, 'aria-checked', String((choice?.seat ?? null) === owner));
          return control;
        });
        setChildren(chips, ownerChips);
        setHidden(noPlayers, owners.length > 0 || unit || animals);
        setChildren(starts, unit ? startLines(owners, owner) : []);
        roving.rest();
      }
      const field: LevelField = entry.thing === 'landscape' ? entry.level : { kind: 'fixed' };
      const isDeposit = entry.thing === 'landscape' && field.kind === 'amount';
      setHidden(infiniteSwitch.row, !isDeposit);
      if (isDeposit) showInfinite(infinite, placing);
      const placed = infinite && placing !== 'brush';
      conditionOf = entry.thing === 'landscape' && field.kind === 'condition' ? entry : null;
      setHidden(condition.row, conditionOf === null);
      if (conditionOf !== null) condition.field.show(conditionPct(conditionOf.kind, level));
      const hideLevel = field.kind === 'fixed' || field.kind === 'condition' || (isDeposit && placed);
      setHidden(levelRow, hideLevel);
      setHidden(chestSearch.element, field.kind !== 'chest');
      setHidden(chestEmpty, field.kind !== 'chest');
      if (hideLevel) {
        shown = null;
        chestSearch.input.value = '';
        settle();
        return;
      }
      const caption = captionOf(words, field);
      write(levelLabel, caption);
      levels.button.setAttribute('aria-label', caption);
      // Another kind starts with the whole list.
      if (shown?.entry !== entry) chestSearch.input.value = '';
      if (entry.thing === 'landscape') {
        shown = { entry, choices: levelChoices(words, entry, field, level, deps.chestReward), level, random };
        showLevels();
      }
      settle();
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

/** The level fields the level list offers; a wall's condition is typed instead. */
type ListedLevel = Exclude<LevelField, { kind: 'fixed' } | { kind: 'condition' }>;

function captionOf(words: EditorMessages['objects'], field: ListedLevel): string {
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

/** The levels a kind offers, from the lowest up, each under its kind's words; a chest's by its reward
 *  for one at `held`. */
function levelChoices(
  words: EditorMessages['objects'],
  entry: LandscapeEntry,
  field: ListedLevel,
  held: number,
  chestReward: PlaceOptionsDeps['chestReward'],
): LevelChoice[] {
  const highest = entry.kind.highest;
  const { options } = words;
  if (field.kind === 'chest')
    return chestChoices(options, CHEST_NUMBERS, held, (contents) => chestReward(field.chest, contents)).map(
      (choice) => ({ level: choice.contents, label: choice.label, group: choice.group }),
    );
  const choiceOf = (level: number): LevelChoice => {
    const plain = (label: string): LevelChoice => ({ level, label, group: null });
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
    }
  };
  return Array.from({ length: highest }, (_, at) => choiceOf(at + 1));
}
