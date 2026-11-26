import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { OBJECT_CATEGORIES, type ObjectCategory } from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import type { ChestKind } from '@open-northland/sim';
import { localizedMapText } from '../../../../game/map/strings.js';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setDisabled,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import {
  bcp47Tag,
  compareLabels,
  currentLocale,
  formatMessage,
  mapTextLanguage,
} from '../../../../i18n/index.js';
import type { AmountSource } from '../../layers/amounts.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { letterOf } from '../../shell/keys.js';
import { createSearchField } from '../../shell/search-field.js';
import { seatColourName } from '../../shell/seat-ink.js';
import { depositAmounts } from './amounts.js';
import {
  type CatalogueContent,
  type CatalogueEntry,
  defaultLevel,
  highestLevel,
  objectCatalogue,
  searchCatalogue,
} from './catalogue.js';
import { createPlaceOptions, type OwnerChoice } from './options.js';
import { createPlaceTool, type ObjectsMap } from './place-tool.js';
import { createCatalogueTiles } from './tiles.js';
import './objects.css';

/** The stage's tools (UI.md "Tools"), in their order, with their letters. */
const TOOLS = [
  { id: 'scatter', key: 'B' },
  { id: 'place', key: 'P' },
  { id: 'select', key: 'S' },
  { id: 'erase', key: 'E' },
] as const;
type ToolId = (typeof TOOLS)[number]['id'];
/** The tools built so far; the others say they are still being built. */
const BUILT_TOOLS: ReadonlySet<ToolId> = new Set(['place']);
/** The categories whose things the stage places so far: the landscape objects. */
const PLACED_CATEGORIES: ReadonlySet<ObjectCategory> = new Set([
  'trees',
  'rocks',
  'deposits',
  'effects',
  'other',
]);
const FIRST_CATEGORY: ObjectCategory = 'trees';
/** Kinds the „Ostatnie” row keeps. An editor design value after UI.md. */
const RECENT_KINDS = 4;

/** What the stage reads of the content and the view. */
export interface ObjectsContent {
  readonly catalogue: CatalogueContent;
  /** The kinds of the map's ground patterns. */
  readonly grounds: GroundTable;
  /** The sprite the map's loader gives a kind at a level. */
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  /** What a chest of `kind` with contents type `contents` hands out, null for no reward of its own. */
  readonly chestReward: (kind: ChestKind, contents: number) => string | null;
}

export interface ObjectsStageDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly content: ObjectsContent;
  readonly map: ObjectsMap;
  readonly toast: (text: string) => void;
}

/** The Obiekty stage. */
export interface ObjectsStage {
  readonly element: HTMLElement;
  /** The stage opened: its chosen tool takes up the map again. */
  opened(): void;
  /** Another stage opened: the tool lets go of the map. */
  left(): void;
  /** The map's deposits and shoals with how much each holds, for „Zasoby złóż”. */
  readonly amounts: AmountSource;
  dispose(): void;
}

/**
 * The Obiekty stage (UI.md "Obiekty"): the four tool tiles, and for „Postaw” the category chips, the
 * „Ostatnie” row, the search and the catalogue of the content's landscape objects with the options of
 * the chosen kind. What the author chooses lives for the session; every placement is one undo step.
 */
export function createObjectsStage(deps: ObjectsStageDeps): ObjectsStage {
  const { model } = deps;
  const words = deps.words.objects;
  const locale = bcp47Tag();
  const lifetime = new AbortController();
  const compare = compareLabels(locale);
  const catalogue = [...objectCatalogue(deps.content.catalogue, words.categories)].sort((a, b) =>
    compare(a.label, b.label),
  );
  const byName = new Map(catalogue.map((entry) => [entry.kind.name, entry]));
  const inCategory = (category: ObjectCategory) =>
    catalogue.filter((entry) => entry.kind.category === category);
  const first = inCategory(FIRST_CATEGORY)[0] ?? catalogue[0];

  const amounts = depositAmounts(model.main.terrain, catalogue);
  const root = element('div', 'editor-stage__body editor-objects');
  if (first === undefined)
    return { element: root, opened: () => {}, left: () => {}, amounts, dispose: () => {} };

  /** What the author chose, for the session. */
  let tool: ToolId | null = 'place';
  let open = false;
  let category: ObjectCategory = first.kind.category;
  let chosen: CatalogueEntry = first;
  let recent: CatalogueEntry[] = [];
  let owner: number | null = null;
  /** The level last chosen for each kind. */
  const levels = new Map<CatalogueEntry, number>();
  const levelOf = (entry: CatalogueEntry): number => levels.get(entry) ?? defaultLevel(entry);

  // ---------- tools ----------
  const toolRow = element('div', 'editor-objects__tools');
  toolRow.setAttribute('role', 'toolbar');
  toolRow.setAttribute('aria-label', words.tools.label);
  const toolTiles = TOOLS.map(({ id, key }) => {
    const tile = button('on-button editor-objects__tool');
    const icon = element('span', 'editor-objects__art');
    icon.setAttribute('aria-hidden', 'true');
    write(icon, key);
    const label = element('span', '');
    write(label, words.tools[id]);
    tile.append(icon, label);
    const tip = `${words.tools[`${id}Tip`]} ${formatMessage(words.tools.key, { key })}`;
    if (BUILT_TOOLS.has(id)) setTip(tile, tip);
    else {
      setDisabled(tile, true);
      setTip(tile, formatMessage(words.tools.notBuilt, { tip }));
    }
    tile.addEventListener('click', () => {
      if (BUILT_TOOLS.has(id)) chooseTool(id);
    });
    return { id, tile };
  });
  toolRow.append(...toolTiles.map(({ tile }) => tile));
  const toolRoving = rovingGrid(toolRow, (): GridLines => [toolTiles.map(({ tile }) => tile)]);

  // ---------- catalogue ----------
  const block = element('div', 'editor-objects__block');
  const chips = element('div', 'editor-objects__chips');
  chips.setAttribute('role', 'toolbar');
  chips.setAttribute('aria-label', words.categories.label);
  const chipOf = OBJECT_CATEGORIES.map((id) => {
    const chip = button('on-button editor-objects__chip');
    write(chip, words.categories[id].label);
    const { tip } = words.categories[id];
    if (PLACED_CATEGORIES.has(id)) setTip(chip, tip);
    else {
      setDisabled(chip, true);
      setTip(chip, formatMessage(words.categories.notBuilt, { tip }));
    }
    chip.addEventListener('click', () => {
      if (PLACED_CATEGORIES.has(id)) chooseCategory(id);
    });
    return { id, chip };
  });
  chips.append(...chipOf.map(({ chip }) => chip));
  const chipRoving = rovingGrid(chips, (): GridLines => [chipOf.map(({ chip }) => chip)]);

  const recentRow = element('div', 'editor-objects__recent');
  const recentLabel = element('span', 'editor-objects__caption');
  write(recentLabel, words.recent);
  const recentNone = element('span', 'editor-note');
  write(recentNone, words.recentNone);
  const recentButtons = new Map<CatalogueEntry, HTMLButtonElement>();
  const recentButton = (entry: CatalogueEntry): HTMLButtonElement => {
    const known = recentButtons.get(entry);
    if (known !== undefined) return known;
    const control = button('on-button editor-objects__recent-kind');
    write(control, entry.label);
    setTip(control, entry.kind.name);
    control.addEventListener('click', () => choose(entry));
    recentButtons.set(entry, control);
    return control;
  };

  const search = createSearchField(
    { placeholder: words.search, label: words.searchLabel, tip: words.searchTip },
    'editor-objects__search',
    () => showCatalogue(),
  );
  const tiles = createCatalogueTiles(words, deps.content.sprite, (entry) => choose(entry));
  const options = createPlaceOptions({
    words,
    owners: () => ownerChoices(model, deps.map),
    chestReward: deps.content.chestReward,
    onLevel(level) {
      levels.set(chosen, Math.min(highestLevel(chosen), Math.max(1, level)));
      showOptions();
    },
    onOwner(next) {
      owner = next;
      showOptions();
    },
  });
  block.append(chips, recentRow, search.element, tiles.element, options.element);
  root.append(toolRow, block);

  const placeTool = createPlaceTool({
    words,
    model,
    history: deps.history,
    grounds: deps.content.grounds,
    map: deps.map,
    sprite: deps.content.sprite,
    toast: deps.toast,
    placing: () => ({ entry: chosen, level: levelOf(chosen), owner: chosen.kind.ownable ? owner : null }),
    took(name, level, takenOwner) {
      const entry = byName.get(name);
      if (entry === undefined) {
        deps.toast(formatMessage(words.notOffered, { kind: name }));
        return;
      }
      levels.set(entry, Math.min(highestLevel(entry), Math.max(1, level)));
      if (entry.kind.ownable) owner = takenOwner;
      choose(entry);
      deps.toast(formatMessage(words.picked, { kind: entry.label }));
    },
    putDown() {
      tool = null;
      showTools();
    },
  });

  // ---------- drawing ----------
  function showTools(): void {
    for (const { id, tile } of toolTiles) setAttribute(tile, 'aria-pressed', String(id === tool));
    toolRoving.rest();
  }
  function showCatalogue(): void {
    const query = search.input.value.trim();
    const searching = query !== '';
    for (const { id, chip } of chipOf)
      setAttribute(chip, 'aria-pressed', String(!searching && id === category));
    chipRoving.rest();
    const entries = searching ? searchCatalogue(catalogue, query, locale) : inCategory(category);
    tiles.show(entries, chosen, formatMessage(words.noMatch, { query }));
  }
  function showRecent(): void {
    const controls = recent.map(recentButton);
    for (const [entry, control] of recentButtons)
      setAttribute(control, 'aria-pressed', String(entry === chosen));
    // The kind chosen from the row moves to its front, and a moved button loses the keyboard.
    const focused = document.activeElement;
    setChildren(recentRow, [recentLabel, ...(controls.length === 0 ? [recentNone] : controls)]);
    if (focused instanceof HTMLElement && focused !== document.activeElement && recentRow.contains(focused))
      focused.focus({ preventScroll: true });
  }
  function showOptions(): void {
    options.show(chosen, levelOf(chosen), chosen.kind.ownable ? owner : null);
    placeTool.refresh();
  }

  // ---------- choosing ----------
  function chooseTool(id: ToolId): void {
    tool = id;
    showTools();
    if (open) placeTool.arm();
  }
  /** A chip shows its category, whose first kind is chosen unless the chosen one is in it. */
  function chooseCategory(id: ObjectCategory): void {
    category = id;
    search.input.value = '';
    const firstOf = inCategory(id)[0];
    if (firstOf !== undefined && chosen.kind.category !== id) select(firstOf);
    else showCatalogue();
  }
  /** Place `entry` from now on, with „Postaw” on the map. */
  function select(entry: CatalogueEntry): void {
    chosen = entry;
    if (search.input.value.trim() === '') category = entry.kind.category;
    showCatalogue();
    showRecent();
    showOptions();
    if (tool !== 'place') chooseTool('place');
  }
  /** The author chose `entry`, which also leads „Ostatnie” (UI.md "Catalogue"). */
  function choose(entry: CatalogueEntry): void {
    recent = [entry, ...recent.filter((other) => other !== entry)].slice(0, RECENT_KINDS);
    select(entry);
  }

  // The tool's letter, as UI.md "Keyboard" gives each tool one; the others' letters wait for their tools.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!open || event.repeat || event.ctrlKey || event.metaKey || event.altKey || isFieldKey(event))
        return;
      const letter = letterOf(event);
      const found = TOOLS.find(({ key }) => key.toLowerCase() === letter);
      if (found === undefined || !BUILT_TOOLS.has(found.id)) return;
      event.preventDefault();
      chooseTool(found.id);
    },
    { signal: lifetime.signal },
  );

  showTools();
  showCatalogue();
  showRecent();
  showOptions();
  return {
    element: root,
    opened() {
      open = true;
      if (tool === 'place') placeTool.arm();
    },
    left() {
      open = false;
      placeTool.release();
    },
    amounts,
    dispose() {
      lifetime.abort();
      placeTool.dispose();
      tiles.dispose();
    },
  };
}

/** The players a wall may belong to, by script number: the authored name, or the lobby colour. */
function ownerChoices(model: MapModel, map: ObjectsMap): readonly OwnerChoice[] {
  const { script, strings } = model.main;
  const language = mapTextLanguage(currentLocale());
  return [...script.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      colour: map.ownerColour(seat.seat),
      name:
        (seat.name === undefined ? undefined : localizedMapText(strings.texts[seat.name], language)) ??
        seatColourName(seat.colour),
    }));
}
