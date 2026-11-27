import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroundTable, GroupId, RuleId, Seat } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  type CategoryFilter,
  type CensusKind,
  freeNodes,
  isOwnedUnit,
  type LandscapeKind,
  type LatticeNode,
  type SetChecks,
  setSize,
} from '@open-northland/editor/objects';
import { type HeadquartersTest, headquartersOf, type ObjectMeasure } from '@open-northland/editor/players';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import type { MapObjectSprite } from '@open-northland/render';
import type { ChestKind } from '@open-northland/sim';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { NodeRange } from '../../layers/range.js';
import { focusFirstKey } from '../../shell/control-key.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { letterOf } from '../../shell/keys.js';
import { keepKeyboardOnPanel } from '../../shell/panel-keyboard.js';
import { seatColourName } from '../../shell/seat-ink.js';
import type { PlayerChoices } from '../players/choices.js';
import { depositAmounts, depositUnits, FISH_TINT, PLAIN_TINT, resourceTint } from './amounts.js';
import {
  type CatalogueEntry,
  categoryOf,
  defaultLevel,
  type LandscapeEntry,
  levelRange,
  rarelyPlaced,
  type ShoalEntry,
} from './catalogue.js';
import { createEraseOptions } from './erase-options.js';
import { createEraseTool, type EraserOptions } from './erase-tool.js';
import { createFindFoot } from './find.js';
import { createHiddenLine } from './hidden-line.js';
import { kindPickerKinds } from './kind-picker.js';
import type { ObjectsMap } from './map.js';
import { createPlaceOptions, type OwnerChoice } from './options.js';
import { seatNaming } from './owned/placing.js';
import { createOwnedUnits, ownedCatalogue } from './owned/units.js';
import { createPicker } from './picker.js';
import { createPlaceTool, type Taken } from './place-tool.js';
import { createScatterBlock } from './scatter-block.js';
import type { ObjectClipboard } from './select/clipboard.js';
import { onlyThing, type Thing, thingSet } from './select/hit.js';
import { createObjectProperties } from './select/object-properties.js';
import { createSelectPanel } from './select/panel.js';
import { setRefusalText } from './select/refusals.js';
import { createRuleLinks } from './select/rule-links.js';
import { createSelectTool } from './select/select-tool.js';
import { createSelectionSummary } from './select/summary.js';
import './objects.css';

/** The stage's tools (UI.md "Tools"), in their order, with their letters. */
const TOOLS = [
  { id: 'scatter', key: 'B' },
  { id: 'place', key: 'P' },
  { id: 'select', key: 'S' },
  { id: 'erase', key: 'E' },
] as const;
type ToolId = (typeof TOOLS)[number]['id'];
const LEFT_BUTTON = 0;
/** The keys that take the selection off the map (UI.md "Tools"), and the letters of the clipboard's
 *  keys with Ctrl or Cmd. */
const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);
const COPY_LETTER = 'c';
const PASTE_LETTER = 'v';
/** „Rozmiar gumki” as the stage opens (UI.md "Tools"). An editor design value. */
const ERASER_SIZE = 5;
const SMALLER_KEY = '[';
const LARGER_KEY = ']';
const SMALLER_CODE = 'BracketLeft';
const LARGER_CODE = 'BracketRight';

/** What the stage reads of the content and the view. */
export interface ObjectsContent {
  /** Every landscape kind of the content, in the catalogue's order. */
  readonly catalogue: readonly CatalogueEntry[];
  /** The kinds of the map's ground patterns. */
  readonly grounds: GroundTable;
  /** What each landscape object is to „Porównanie startów”. */
  readonly measure: ObjectMeasure;
  /** The sprite the map's loader gives a kind at a level. */
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  /** What a chest of `kind` with contents type `contents` hands out, null for no reward of its own. */
  readonly chestReward: (kind: ChestKind, contents: number) => string | null;
  /** The label of the landscape graphic of content index `index`, which the hex line names it by; null
   *  for one the catalogue lacks. */
  readonly graphicLabel: (index: number) => string | null;
  /** The game's name of an animal species by its slug, the slug where the content lacks it. */
  readonly speciesLabel: (species: string) => string;
  /** Paint the game's picture of a species into `image`, `boxPx` square; false where it has none. */
  readonly animalPicture: (image: HTMLImageElement, species: string, boxPx: number) => boolean;
  /** Fill a good icon's frame with the swarm fish, `boxPx` square. */
  readonly fishPicture: (frame: HTMLElement, boxPx: number) => void;
  /** The game's name of a vehicle type by its slug; null for one the content lacks. */
  readonly vehicleName: (slug: string) => string | null;
  /** Every vehicle type by its slug, and whether it sails, as a ship does. */
  readonly vehicles: readonly { readonly slug: string; readonly sails: boolean }[];
  /** The game's name of a signpost. */
  readonly signpost: string;
  /** Paint the game's picture of building type `slug` into `image`, `boxPx` square; false where it has
   *  none. */
  readonly buildingPicture: (image: HTMLImageElement, slug: string, boxPx: number) => boolean;
  /** The levels the chain of house record `house` has, from the lowest. */
  readonly houseLevels: (house: string) => readonly number[];
}

export interface ObjectsStageDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly content: ObjectsContent;
  /** What the Players stage names and offers from the content, which the units a seat owns read. */
  readonly choices: PlayerChoices;
  readonly map: ObjectsMap;
  readonly toast: (text: string) => void;
  /** Paints a good's icon from the game's art. */
  readonly goodIcons: GoodIconPainter;
  /** Open player `seat` in the Players stage, leaving the way back here. */
  readonly openSeat: (seat: Seat) => void;
  /** Open the Players stage with `seat`'s start armed, leaving the way back here. */
  readonly placeStart: (seat: Seat) => void;
  /** Open the Players stage, leaving the way back here. */
  readonly openPlayers: () => void;
  /** Open group `id` in Reguły, leaving the way back here. */
  readonly openGroup: (id: GroupId) => void;
  /** Open rule `id` in Reguły, leaving the way back here. */
  readonly openRule: (id: RuleId) => void;
  /** The objects copied, which outlives the open map. */
  readonly clipboard: ObjectClipboard;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
}

/** The Obiekty stage. */
export interface ObjectsStage {
  readonly element: HTMLElement;
  /** The stage opened: its chosen tool takes up the map again. */
  opened(): void;
  /** Another stage opened: the tool lets go of the map. */
  left(): void;
  /** An undo or a redo stepped through this stage: what it changed comes into view. */
  travelled(): void;
  /** The node under the pointer, or null off the map. */
  hover(node: Tile | null): void;
  /** „Zaznacz” with `thing` selected and brought into view, as a click on it in another stage asks. */
  showThing(thing: Thing): void;
  /** What `thing` is, as its properties name it. */
  nameOf(thing: Thing): string;
  /** Back from Reguły, where a link of the properties led: the selection and the keyboard return. */
  returned(): void;
  /** The map's deposits and shoals with how much each holds, for „Zasoby złóż”. */
  readonly amounts: AmountSource;
  dispose(): void;
}

/**
 * The Obiekty stage (UI.md "Obiekty"): the four tool tiles; for „Postaw” the catalogue of the content's
 * landscape objects, animals and the shoal with the options of the chosen kind, and for „Gumka” what it
 * takes off and its width. What the author chooses lives for the session; every placement and every
 * stroke is one undo step.
 */
export function createObjectsStage(deps: ObjectsStageDeps): ObjectsStage {
  const { model, scope, content } = deps;
  const words = deps.words.objects;
  const lifetime = new AbortController();
  const catalogue: readonly CatalogueEntry[] = [
    ...content.catalogue,
    ...ownedCatalogue(deps.choices, content, words),
  ];
  const byName = new Map(
    catalogue.flatMap((entry) => (entry.thing === 'landscape' ? [[entry.kind.name, entry] as const] : [])),
  );
  const amounts = depositAmounts(scope.terrain, catalogue);
  const root = element('div', 'editor-stage__body editor-objects');
  const first =
    catalogue.find((entry) => categoryOf(entry) === 'trees' && !rarelyPlaced(entry)) ?? catalogue[0];
  if (first === undefined)
    return {
      element: root,
      opened: () => {},
      left: () => {},
      travelled: () => {},
      hover: () => {},
      showThing: () => {},
      nameOf: () => '',
      returned: () => {},
      amounts,
      dispose: () => {},
    };

  /** What the author chose, for the session. */
  let tool: ToolId = 'scatter';
  let selectFilter: CategoryFilter = 'all';
  let open = false;
  let chosen: CatalogueEntry = first;
  /** The owner of a wall or a gate, null for „niczyje”, and of a unit. */
  let owner: number | null = null;
  let unitOwner: number | null = null;
  /** The owner a unit is placed for: the one chosen while the map lists it, else the lowest player. */
  const unitOwnerNow = (): number | null => {
    // A closed player is not in the match, so a unit given to one would vanish from the view at once.
    const seats = scope.script.seats.flatMap((entry) => (entry.type === 'none' ? [] : [entry.seat]));
    return unitOwner !== null && seats.includes(unitOwner)
      ? unitOwner
      : seats.length === 0
        ? null
        : Math.min(...seats);
  };
  /** The owner a placement of `entry` takes: a wall's, a unit's, none for the other kinds. */
  const ownerFor = (entry: CatalogueEntry): number | null =>
    entry.thing === 'owned' ? unitOwnerNow() : ownable(entry) ? owner : null;
  let eraser: EraserOptions = { filter: 'all', size: ERASER_SIZE };
  /** The number last chosen for each kind: a landscape kind's level, a herd's size, a shoal's fish. */
  const levels = new Map<CatalogueEntry, number>();
  const levelOf = (entry: CatalogueEntry): number => levels.get(entry) ?? defaultLevel(entry);
  const keepLevel = (entry: CatalogueEntry, level: number): void => {
    const { least, most } = levelRange(entry);
    levels.set(entry, Math.min(most, Math.max(least, level)));
  };
  /** Whether `entry` may have an owner: a wall or a gate. */
  const ownable = (entry: CatalogueEntry): entry is LandscapeEntry =>
    entry.thing === 'landscape' && entry.kind.ownable;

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
    setTip(tile, `${words.tools[`${id}Tip`]} ${formatMessage(words.tools.key, { key })}`);
    tile.addEventListener('click', () => chooseTool(id));
    return { id, tile };
  });
  toolRow.append(...toolTiles.map(({ tile }) => tile));
  const toolRoving = rovingGrid(toolRow, (): GridLines => [toolTiles.map(({ tile }) => tile)]);

  // ---------- catalogue and options ----------
  const block = element('div', 'editor-objects__block');
  const picker = createPicker({
    words,
    catalogue,
    kinds: kindPickerKinds(words, { sprite: content.sprite, building: content.buildingPicture }),
    label: words.catalogue,
    onChoose(entry, remembered) {
      if (remembered) picker.remember(entry);
      select(entry);
    },
  });
  const options = createPlaceOptions({
    words,
    owners: () => ownerChoices(scope, deps.map, deps.choices.isHeadquarters),
    chestReward: content.chestReward,
    onLevel(level) {
      keepLevel(chosen, level);
      show();
    },
    onOwner(next) {
      if (chosen.thing === 'owned') unitOwner = next;
      else owner = next;
      show();
    },
    starts: { placeStart: deps.placeStart, openPlayers: deps.openPlayers },
  });
  const eraseOptions = createEraseOptions(words, (next) => {
    eraser = { ...eraser, ...next };
    show();
  });
  block.append(picker.element, options.element, eraseOptions.element);
  root.append(toolRow, block);
  const kinds = new Map<string, LandscapeKind>(
    catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.kind] as const] : [],
    ),
  );
  // One answer for every tool whether a node is free for a landscape object; a building's walls come from
  // the world the view shows.
  const free = freeNodes(scope, (hx, hy) => deps.map.buildingAt(hx, hy) !== null);
  const eraseTool = createEraseTool({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    kinds,
    map: deps.map,
    options: () => eraser,
    erases: () => open && tool === 'erase' && !deps.busy(),
    toast: deps.toast,
    keyboardBack: () => root.focus({ preventScroll: true }),
  });
  const scatter = createScatterBlock({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    content,
    kinds,
    free,
    map: deps.map,
    toast: deps.toast,
    scatters: () => open && tool === 'scatter' && !deps.busy(),
    chose() {
      show();
      if (tool !== 'scatter') chooseTool('scatter');
    },
  });
  block.prepend(scatter.picker);
  block.append(scatter.options);
  const ownedUnits = createOwnedUnits({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    choices: deps.choices,
    content,
    map: deps.map,
    goodIcons: deps.goodIcons,
    owners: () => ownerChoices(scope, deps.map, deps.choices.isHeadquarters).filter((owner) => !owner.closed),
    links: (unit) => links.of(unit),
  });
  const owned = ownedUnits.names;
  const foot = createFindFoot({
    words,
    scope: () => scope,
    kinds,
    ownedKind: owned.kindOf,
    labelOf: (kind: CensusKind) => {
      switch (kind.thing) {
        case 'landscape':
          return byName.get(kind.name)?.label ?? kind.name;
        case 'herd':
          return content.speciesLabel(kind.species);
        case 'owned':
          return owned.label(kind.kind);
        case 'shoal':
          return words.shoal;
      }
    },
    map: deps.map,
  });
  const hidden = createHiddenLine(words, deps.openSeat);
  foot.element.append(hidden.element);
  hidden.show(scope.script);
  root.append(foot.element);

  const placeTool = createPlaceTool({
    words,
    model,
    scope,
    history: deps.history,
    grounds: content.grounds,
    free,
    owned: ownedUnits.placing,
    ownedAt: (hx, hy) => ownedUnits.takenAt(hx, hy),
    map: deps.map,
    sprite: content.sprite,
    labelOf: (name) => byName.get(name)?.label ?? name,
    amount: ({ entry, level }) => {
      if (entry.thing !== 'landscape')
        return { text: String(level), tint: entry.thing === 'shoal' ? FISH_TINT : PLAIN_TINT };
      return entry.level.kind === 'amount'
        ? { text: String(depositUnits(entry.kind, level)), tint: resourceTint(entry.level.goodId) }
        : null;
    },
    toast: deps.toast,
    placing: () => ({ entry: chosen, level: levelOf(chosen), owner: ownerFor(chosen) }),
    took(taken) {
      const entry = takenEntry(taken);
      if (entry === undefined) {
        const kind =
          taken.thing === 'landscape'
            ? taken.name
            : taken.thing === 'herd'
              ? taken.species
              : taken.thing === 'owned'
                ? taken.slug
                : '';
        deps.toast(formatMessage(words.notOffered, { kind }));
        return;
      }
      if (taken.thing === 'landscape') keepLevel(entry, taken.level);
      if (taken.thing === 'shoal') keepLevel(entry, taken.count);
      if (taken.thing === 'landscape' && ownable(entry)) owner = taken.owner;
      if (taken.thing === 'owned' && taken.owner !== null) unitOwner = taken.owner;
      picker.remember(entry);
      select(entry);
      picker.reveal(entry);
      deps.toast(formatMessage(words.picked, { kind: entry.label }));
    },
    putDown: () => chooseTool('select'),
  });

  // ---------- „Zaznacz” ----------
  /** The key of the link the author left the stage by, which the way back gives the keyboard again. */
  let leftBy: string | null = null;
  const links = createRuleLinks({
    words: deps.words,
    model,
    openGroup(id, at) {
      leftBy = at;
      deps.openGroup(id);
    },
    openRule(id, at) {
      leftBy = at;
      deps.openRule(id);
    },
  });
  const checks: SetChecks = {
    grounds: content.grounds,
    kinds,
    buildingOn: (node) => deps.map.buildingOn(node),
    stands: (hx, hy) => deps.map.walkable(hx, hy),
    owned(unit, leaving) {
      const scoped = ownedUnits.placing.scope(unit, leaving);
      return 'refusal' in scoped ? { said: scoped.refusal } : scoped.scope;
    },
  };
  const shoalEntry = catalogue.find((entry): entry is ShoalEntry => entry.thing === 'shoal') ?? null;
  const landscapeEntries = catalogue.filter((entry): entry is LandscapeEntry => entry.thing === 'landscape');
  const landscapeLabel = (name: string): string => byName.get(name)?.label ?? name;
  const unitNameOf = (id: string): string | null => {
    const unit = scope.script.units.find((each) => each.id === id);
    if (unit === undefined) return null;
    return isOwnedUnit(unit) ? owned.unitName(unit) : content.speciesLabel(unit.species);
  };
  const objectProperties = createObjectProperties({
    words: deps.words,
    model,
    history: deps.history,
    grounds: content.grounds,
    kinds,
    landscape: landscapeEntries,
    shoal: shoalEntry,
    speciesLabel: content.speciesLabel,
    owners: () => ownerChoices(scope, deps.map, deps.choices.isHeadquarters),
    chestReward: content.chestReward,
    links,
    move: (thing, to) => selectTool.moveTo(thing, to),
  });
  const summary = createSelectionSummary({
    words: deps.words,
    model,
    history: deps.history,
    kinds,
    landscapeLabel,
    speciesLabel: content.speciesLabel,
    unitLabel: owned.unitName,
    owners: () => ownerChoices(scope, deps.map, deps.choices.isHeadquarters),
    links,
  });
  const { properties } = ownedUnits;
  const selectTool = createSelectTool({
    words: deps.words,
    model,
    history: deps.history,
    map: deps.map,
    clipboard: deps.clipboard,
    kinds,
    checks,
    filter: () => selectFilter,
    selects: () => open && tool === 'select' && !deps.busy(),
    refusalText: (refusal) =>
      setRefusalText(deps.words, refusal, {
        landscapeLabel,
        unitName: (unit) => (isOwnedUnit(unit) ? owned.unitName(unit) : content.speciesLabel(unit.species)),
        ownedRefusal: (refused, building) => ownedUnits.placing.refusalText(refused, building),
        thingOn: (hx, hy) => {
          const { terrain } = scope;
          const node = hy * terrain.width * HALF_CELLS_PER_CELL + hx;
          const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
          return name === undefined ? null : landscapeLabel(name);
        },
      }),
    unitName: unitNameOf,
    toast: deps.toast,
    keyboardBack: () => root.focus({ preventScroll: true }),
    changed: () => showSelection(),
  });
  const selectPanel = createSelectPanel({
    words,
    views: [properties.element, objectProperties.element, summary.element],
    filter(next) {
      selectFilter = next;
      showSelection();
    },
    actions: {
      copy: () => selectTool.copy(),
      paste: () => selectTool.paste(),
      remove: () => selectTool.remove(),
      deselect: () => selectTool.deselect(),
    },
  });
  block.append(selectPanel.element);
  /** The properties and the summary of what is selected, and the block's state. */
  function showSelection(): void {
    const set = selectTool.selected();
    const count = setSize(set);
    const [id] = count === 1 ? set.units : [];
    const unit = id === undefined ? undefined : scope.script.units.find((each) => each.id === id);
    properties.show(unit !== undefined && isOwnedUnit(unit) ? unit : null);
    objectProperties.show(count === 1 && (unit === undefined || !isOwnedUnit(unit)) ? onlyThing(set) : null);
    summary.show(set);
    const copied = deps.clipboard.held;
    selectPanel.show({
      filter: selectFilter,
      selected: count,
      copied: copied === null ? null : copied.landscape.length + copied.shoals.length + copied.units.length,
      pasting: selectTool.pasting(),
    });
    // A control the selection's change took away hands the keyboard to the panel.
    const held = document.activeElement;
    const lost =
      held === null ||
      held === document.body ||
      (held instanceof HTMLElement &&
        root.contains(held) &&
        (held.closest('[hidden]') !== null || isDisabled(held)));
    if (open && lost) root.focus({ preventScroll: true });
  }

  /** The kind of the catalogue Alt + click took. */
  function takenEntry(taken: Taken): CatalogueEntry | undefined {
    if (taken.thing === 'landscape') return byName.get(taken.name);
    return catalogue.find((entry) =>
      taken.thing === 'herd'
        ? entry.thing === 'herd' && entry.species === taken.species
        : taken.thing === 'owned'
          ? entry.thing === 'owned' && entry.kind === taken.kind && entry.slug === taken.slug
          : entry.thing === 'shoal',
    );
  }
  /** The tools, the catalogue and the options as the author's choices stand. */
  function show(): void {
    for (const { id, tile } of toolTiles) setAttribute(tile, 'aria-pressed', String(id === tool));
    toolRoving.rest();
    const armed = tool === 'place';
    const erasing = tool === 'erase';
    const scattering = tool === 'scatter';
    const selecting = tool === 'select';
    picker.element.hidden = erasing || scattering || selecting;
    options.element.hidden = erasing || scattering || selecting;
    eraseOptions.element.hidden = !erasing;
    selectPanel.element.hidden = !selecting;
    selectTool.refresh();
    picker.show(chosen, armed);
    options.show(chosen, levelOf(chosen), ownerFor(chosen), true);
    eraseOptions.show(eraser);
    placeTool.refresh();
    eraseTool.refresh();
    scatter.show(scattering);
    showShoals();
  }
  /** While „Postaw” places the shoal or „Rozsiej” sows shoals, every shoal shows with its fish: the world
   *  draws them only as fish swimming, which a shoal of few fish hardly shows. */
  function showShoals(): void {
    const placing =
      open &&
      ((tool === 'place' && chosen.thing === 'shoal') || (tool === 'scatter' && scatter.sowsShoals()));
    deps.map.marks.shoals(placing ? scope.terrain.fish : null);
  }
  function chooseTool(id: ToolId): void {
    tool = id;
    if (open && id !== 'place') placeTool.release();
    show();
    if (open && id === 'place') placeTool.arm();
  }
  /** Place `entry` from now on, with „Postaw” on the map. */
  function select(entry: CatalogueEntry): void {
    chosen = entry;
    show();
    if (tool !== 'place') chooseTool('place');
  }

  keepKeyboardOnPanel(deps.map.canvas, root, () => open, lifetime.signal);
  // With „Rozsiej”, Alt + click takes the kind of the object under the pointer and takes up „Postaw”
  // with it.
  deps.map.canvas.addEventListener(
    'pointerup',
    (event) => {
      if (!open || tool !== 'scatter' || !event.altKey || event.button !== LEFT_BUTTON) return;
      const at = deps.map.nodeAt(event.clientX, event.clientY);
      if (at !== null) placeTool.takeAt(at, { alt: true, clientX: event.clientX, clientY: event.clientY });
    },
    { signal: lifetime.signal },
  );
  /** The nodes the last change of the map's objects, shoals or units touched, which an undo or a redo
   *  brings into view. */
  let changed: NodeRange | null = null;
  /** The units as the last change of the script left them. */
  let units = scope.script.units;
  const stopListening = model.listen((change) => {
    if (change.subMap !== scope.subMap) return;
    if (change.kind === 'document' && change.document === 'script') {
      const before = units;
      units = scope.script.units;
      changed = movedUnits(before, units) ?? changed;
      // A change of the seats shows or hides units that did not move, and a change of the seats or their
      // headquarters changes the owners „Postaw” offers, also while another stage is open.
      foot.changed(null);
      hidden.show(scope.script);
      if (change.parts.some((part) => part === 'seats' || part === 'units'))
        options.show(chosen, levelOf(chosen), ownerFor(chosen), true);
      return;
    }
    if (change.kind === 'fish' || (change.kind === 'nodes' && change.lane === 'objectType')) {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      changed = { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy };
      foot.changed(changed);
    }
    if (change.kind === 'fish') showShoals();
  });

  // The tool's letter, as UI.md "Keyboard" gives each tool one. `[` and `]` change the width of the brush
  // of „Rozsiej” or „Gumka”. Ctrl + C copies the selection of „Zaznacz”, and Ctrl + V from any tool takes
  // up „Zaznacz” and its paste.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!open || event.altKey || isFieldKey(event) || deps.busy()) return;
      if (event.ctrlKey || event.metaKey) {
        const letter = letterOf(event);
        if (event.shiftKey || event.repeat || (letter !== COPY_LETTER && letter !== PASTE_LETTER)) return;
        event.preventDefault();
        if (letter === PASTE_LETTER) {
          if (tool !== 'select') chooseTool('select');
          selectTool.paste();
        } else if (tool === 'select') selectTool.copy();
        return;
      }
      const smaller = event.key === SMALLER_KEY || event.code === SMALLER_CODE;
      const larger = event.key === LARGER_KEY || event.code === LARGER_CODE;
      if ((tool === 'erase' || tool === 'scatter') && (smaller || larger)) {
        event.preventDefault();
        const step = larger ? BRUSH_SIZE.step : -BRUSH_SIZE.step;
        if (tool === 'scatter') scatter.resize(step);
        else
          eraser = {
            ...eraser,
            size: Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, eraser.size + step)),
          };
        show();
        return;
      }
      if (tool === 'select' && setSize(selectTool.selected()) > 0 && REMOVE_KEYS.has(event.key)) {
        event.preventDefault();
        selectTool.remove();
        return;
      }
      if (event.repeat) return;
      const letter = letterOf(event);
      const found = TOOLS.find(({ key }) => key.toLowerCase() === letter);
      if (found === undefined) return;
      event.preventDefault();
      chooseTool(found.id);
    },
    { signal: lifetime.signal },
  );

  show();
  return {
    element: root,
    opened() {
      open = true;
      foot.shown(true);
      showShoals();
      selectTool.refresh();
      if (tool === 'place') placeTool.arm();
      else if (tool === 'erase') eraseTool.refresh();
      else if (tool === 'scatter') scatter.refresh();
    },
    left() {
      // Another stage opening while this one was not open leaves that stage's mouse line alone.
      if (!open) return;
      open = false;
      foot.shown(false);
      showShoals();
      placeTool.release();
      selectTool.refresh();
      eraseTool.refresh();
      scatter.refresh();
      deps.map.setMouse(null);
    },
    hover(node) {
      eraseTool.hover(node);
      scatter.hover(node);
    },
    travelled() {
      if (changed !== null) deps.map.reveal(changed);
      changed = null;
    },
    showThing(thing) {
      if (tool !== 'select') chooseTool('select');
      selectTool.select(thingSet(thing));
      const node = selectTool.nodeOfThing(thing);
      if (node !== null) deps.map.reveal({ x0: node.hx, x1: node.hx, y0: node.hy, y1: node.hy });
    },
    nameOf(thing) {
      if (thing.kind === 'unit') return unitNameOf(thing.id) ?? thing.id;
      if (thing.kind === 'shoal') return words.shoal;
      const { terrain } = scope;
      const name = terrain.names.objects[terrain.lanes.objectType[thing.node] ?? NO_OBJECT];
      return name === undefined ? '' : landscapeLabel(name);
    },
    returned() {
      if (tool !== 'select') chooseTool('select');
      const key = leftBy;
      leftBy = null;
      focusFirstKey(root, key === null ? [] : [key], root);
    },
    amounts,
    dispose() {
      lifetime.abort();
      stopListening();
      placeTool.dispose();
      selectTool.dispose();
      eraseTool.dispose();
      scatter.dispose();
      foot.dispose();
      picker.dispose();
    },
  };
}

/** Whether `control` is a button that takes no press now. */
const isDisabled = (control: HTMLElement): boolean =>
  control instanceof HTMLButtonElement && control.disabled;

/** The nodes of the units one list holds and the other does not, or null where both hold the same. */
function movedUnits(before: readonly LatticeNode[], after: readonly LatticeNode[]): NodeRange | null {
  const held = new Set(before);
  const kept = new Set(after);
  let box: NodeRange | null = null;
  const grow = (unit: LatticeNode): void => {
    box =
      box === null
        ? { x0: unit.hx, x1: unit.hx, y0: unit.hy, y1: unit.hy }
        : {
            x0: Math.min(box.x0, unit.hx),
            x1: Math.max(box.x1, unit.hx),
            y0: Math.min(box.y0, unit.hy),
            y1: Math.max(box.y1, unit.hy),
          };
  };
  for (const unit of before) if (!kept.has(unit)) grow(unit);
  for (const unit of after) if (!held.has(unit)) grow(unit);
  return box;
}

/** The players a wall or a unit may belong to, by script number: the authored name, or the lobby
 *  colour; and whether an open player has no start, a headquarters. */
function ownerChoices(
  scope: MapScopeModel,
  map: ObjectsMap,
  isHeadquarters: HeadquartersTest,
): readonly OwnerChoice[] {
  const { script } = scope;
  return [...script.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      colour: map.ownerColour(seat.seat),
      name: seatNaming(scope, seat.seat)?.name ?? seatColourName(seat.colour),
      closed: seat.type === 'none',
      withoutStart:
        seat.type !== 'none' && headquartersOf(script.units, seat.seat, isHeadquarters) === undefined,
    }));
}
