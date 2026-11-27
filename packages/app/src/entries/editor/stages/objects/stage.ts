import type { GroundTable, Seat } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  eraseObjects,
  freeNodes,
  type LandscapeKind,
  type LatticeNode,
  type OwnedUnit,
} from '@open-northland/editor/objects';
import { type HeadquartersTest, headquartersOf } from '@open-northland/editor/players';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import type { MapObjectSprite } from '@open-northland/render';
import type { ChestKind } from '@open-northland/sim';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { button, element, setAttribute, setDisabled, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { NodeRange } from '../../layers/range.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { letterOf } from '../../shell/keys.js';
import type { ToolMouse } from '../../shell/mouse-line.js';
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
  type OwnedKinds,
  ownedEntries,
  rarelyPlaced,
} from './catalogue.js';
import { createEraseOptions } from './erase-options.js';
import { createEraseTool, type EraserOptions } from './erase-tool.js';
import { createFindFoot } from './find.js';
import { askAboutGroups } from './group-question.js';
import { createHiddenLine } from './hidden-line.js';
import { kindPickerKinds } from './kind-picker.js';
import type { ObjectsMap } from './map.js';
import { createPlaceOptions, type OwnerChoice } from './options.js';
import { ownedOn } from './owned-hit.js';
import { ownedNames } from './owned-names.js';
import { createOwnedPlacing, seatNaming } from './owned-placing.js';
import { createOwnedProperties, type OwnedPropertiesDeps } from './owned-properties.js';
import { createPicker } from './picker.js';
import { createPlaceTool, type Taken } from './place-tool.js';
import { createScatterBlock } from './scatter-block.js';
import { createSelectTool } from './select-tool.js';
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
/** The tools built so far; the others say they are still being built. */
const BUILT_TOOLS: ReadonlySet<ToolId> = new Set(['scatter', 'place', 'select', 'erase']);
/** The keys that take the selected unit off the map (UI.md "Tools"). */
const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);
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
  const { model, content } = deps;
  const words = deps.words.objects;
  const lifetime = new AbortController();
  const catalogue: readonly CatalogueEntry[] = [
    ...content.catalogue,
    ...ownedEntries(ownedKindsOf(deps.choices, content), words, bcp47Tag()),
  ];
  const byName = new Map(
    catalogue.flatMap((entry) => (entry.thing === 'landscape' ? [[entry.kind.name, entry] as const] : [])),
  );
  const amounts = depositAmounts(model.main.terrain, catalogue);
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
      amounts,
      dispose: () => {},
    };

  /** What the mouse does on the stage with the tool put down. */
  const toolDown: ToolMouse = { left: words.mouse.toolDown, keys: [] };

  /** What the author chose, for the session. */
  let tool: ToolId | null = 'scatter';
  let open = false;
  let chosen: CatalogueEntry = first;
  /** The owner of a wall or a gate, null for „niczyje”, and of a unit. */
  let owner: number | null = null;
  let unitOwner: number | null = null;
  /** The owner a unit is placed for: the one chosen while the map lists it, else the lowest player. */
  const unitOwnerNow = (): number | null => {
    const seats = model.main.script.seats.map((entry) => entry.seat);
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
    owners: () => ownerChoices(model, deps.map, deps.choices.isHeadquarters),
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
    placeStart: deps.placeStart,
    openPlayers: deps.openPlayers,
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
  const free = freeNodes(model.main, (hx, hy) => deps.map.buildingAt(hx, hy) !== null);
  const eraseTool = createEraseTool({
    words: deps.words,
    model,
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
  const owned = ownedNames({
    words: deps.words,
    choices: deps.choices,
    vehicleName: content.vehicleName,
    signpost: content.signpost,
  });
  const foot = createFindFoot({
    words,
    scope: () => model.main,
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
  hidden.show(model.main.script);
  root.append(foot.element);

  const sails = new Map(content.vehicles.map((vehicle) => [vehicle.slug, vehicle.sails]));
  const ownedPlacing = createOwnedPlacing({
    words: deps.words,
    model,
    choices: deps.choices,
    names: owned,
    sails: (vehicle) => sails.get(vehicle) === true,
    world: () => deps.map.world(),
  });
  const placeTool = createPlaceTool({
    words,
    model,
    history: deps.history,
    grounds: content.grounds,
    free,
    owned: ownedPlacing,
    ownedAt(hx, hy) {
      const unit = ownedOn(model, deps.map, hx, hy);
      if (unit === null) return null;
      const slug =
        unit.kind === 'building'
          ? (deps.choices.houseType(unit.house, unit.level)?.building ?? '')
          : unit.kind === 'person'
            ? unit.job
            : unit.kind === 'vehicle'
              ? unit.vehicle
              : '';
      return { kind: unit.kind, slug, owner: unit.seat === 'wild' ? null : unit.seat };
    },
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
    putDown() {
      tool = null;
      show();
      deps.map.setMouse(toolDown);
    },
  });

  /** Put `next`, an edit of unit `unit`, in place as one undo step named by `step`; `placed` show until the
   *  world has them. */
  const commitUnit: OwnedPropertiesDeps['commit'] = (next, step, unit, placed = []) => {
    commitDocumentEdit(model, deps.history, {
      stage: 'objects',
      subMap: null,
      step: { key: `objects.properties.steps.${step}`, params: { kind: owned.unitName(unit) } },
      swaps: [{ document: 'script', subMap: null, base: model.main.script, next, parts: ['units'] }],
    });
    if (placed.length > 0) deps.map.units.hold(placed);
  };
  /** Take `unit` off the map with the links to it, after asking where that loses more than the unit. */
  const removeUnit = (unit: OwnedUnit): void => {
    const step = {
      name: { key: 'objects.properties.steps.remove', params: { kind: owned.unitName(unit) } },
      stage: 'objects',
    } as const;
    askAboutGroups({
      words: deps.words,
      scope: model.main,
      erased: { nodes: new Set(), shoals: new Set(), units: new Set([unit.id]) },
      count: 1,
      scale: deps.map.scale(),
      erase: (erased) => eraseObjects(model, deps.history, null, erased, step),
      closed: () => root.focus({ preventScroll: true }),
    });
  };
  const properties = createOwnedProperties({
    words: deps.words,
    model,
    choices: deps.choices,
    names: owned,
    placing: ownedPlacing,
    goodIcons: deps.goodIcons,
    owners: () => ownerChoices(model, deps.map, deps.choices.isHeadquarters),
    houseLevels: content.houseLevels,
    commit: commitUnit,
    remove: removeUnit,
    deselect: () => selectTool.select(null),
  });
  block.append(properties.element);
  const selectTool = createSelectTool({
    words,
    model,
    map: deps.map,
    properties,
    putDown() {
      tool = null;
      show();
      deps.map.setMouse(toolDown);
    },
  });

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
    properties.element.hidden = !selecting;
    selectTool.shown(open && selecting);
    picker.show(chosen, armed);
    options.show(chosen, levelOf(chosen), ownerFor(chosen), armed);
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
    deps.map.marks.shoals(placing ? model.main.terrain.fish : null);
  }
  function chooseTool(id: ToolId): void {
    tool = id;
    if (open && id !== 'place') placeTool.release();
    if (open && id !== 'select') selectTool.release();
    show();
    if (open && id === 'place') placeTool.arm();
    if (open && id === 'select') selectTool.arm();
  }
  /** Place `entry` from now on, with „Postaw” on the map. */
  function select(entry: CatalogueEntry): void {
    chosen = entry;
    show();
    if (tool !== 'place') chooseTool('place');
  }

  keepKeyboardOnPanel(deps.map.canvas, root, () => open, lifetime.signal);
  // With the tool put down or with „Rozsiej”, Alt + click takes the kind of the object under the pointer
  // and takes up „Postaw” with it.
  deps.map.canvas.addEventListener(
    'pointerup',
    (event) => {
      if (!open || (tool !== null && tool !== 'scatter') || !event.altKey || event.button !== LEFT_BUTTON)
        return;
      const at = deps.map.nodeAt(event.clientX, event.clientY);
      if (at !== null) placeTool.takeAt(at, { alt: true, clientX: event.clientX, clientY: event.clientY });
    },
    { signal: lifetime.signal },
  );
  /** The nodes the last change of the map's objects, shoals or units touched, which an undo or a redo
   *  brings into view. */
  let changed: NodeRange | null = null;
  /** The units as the last change of the script left them. */
  let units = model.main.script.units;
  const stopListening = model.listen((change) => {
    if (change.subMap !== null) return;
    if (change.kind === 'document' && change.document === 'script') {
      const before = units;
      units = model.main.script.units;
      changed = movedUnits(before, units) ?? changed;
      // A change of the seats shows or hides units that did not move.
      foot.changed(null);
      hidden.show(model.main.script);
      return;
    }
    if (change.kind === 'fish' || (change.kind === 'nodes' && change.lane === 'objectType')) {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      changed = { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy };
      foot.changed(changed);
    }
    if (change.kind === 'fish') showShoals();
  });

  // The tool's letter, as UI.md "Keyboard" gives each tool one; the others' letters wait for their tools.
  // `[` and `]` change the width of the brush of „Rozsiej” or „Gumka”.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!open || event.ctrlKey || event.metaKey || event.altKey || isFieldKey(event) || deps.busy()) return;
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
      const picked = tool === 'select' ? selectTool.selected() : null;
      if (picked !== null && REMOVE_KEYS.has(event.key)) {
        event.preventDefault();
        removeUnit(picked);
        return;
      }
      if (event.repeat) return;
      const letter = letterOf(event);
      const found = TOOLS.find(({ key }) => key.toLowerCase() === letter);
      if (found === undefined || !BUILT_TOOLS.has(found.id)) return;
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
      selectTool.shown(tool === 'select');
      if (tool === 'place') placeTool.arm();
      else if (tool === 'select') selectTool.arm();
      else if (tool === 'erase') eraseTool.refresh();
      else if (tool === 'scatter') scatter.refresh();
      else deps.map.setMouse(toolDown);
    },
    left() {
      // Another stage opening while this one was not open leaves that stage's mouse line alone.
      if (!open) return;
      open = false;
      foot.shown(false);
      showShoals();
      placeTool.release();
      selectTool.release();
      selectTool.shown(false);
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
  model: MapModel,
  map: ObjectsMap,
  isHeadquarters: HeadquartersTest,
): readonly OwnerChoice[] {
  const { script } = model.main;
  return [...script.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      colour: map.ownerColour(seat.seat),
      name: seatNaming(model, seat.seat)?.name ?? seatColourName(seat.colour),
      withoutStart:
        seat.type !== 'none' && headquartersOf(script.units, seat.seat, isHeadquarters) === undefined,
    }));
}

/** What „Budynki i ludzie” lists: the buildings any playable tribe raises, the trades and life stages a
 *  start's people take, the vehicles, the signpost. */
function ownedKindsOf(choices: PlayerChoices, content: ObjectsContent): OwnedKinds {
  const buildings = new Map<string, string>();
  for (const tribe of choices.tribes)
    for (const building of choices.buildingsOf(tribe.slug)) buildings.set(building.slug, building.name);
  return {
    buildings: [...buildings].map(([slug, name]) => ({ slug, name })),
    people: choices.people.map(({ slug, name }) => ({ slug, name })),
    vehicles: content.vehicles.map(({ slug }) => ({ slug, name: content.vehicleName(slug) ?? slug })),
    signpost: content.signpost,
  };
}
