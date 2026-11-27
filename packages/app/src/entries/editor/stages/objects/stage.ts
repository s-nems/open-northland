import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  DENSITY,
  type LandscapeKind,
  type LatticeNode,
  type ScatterOptions,
} from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import type { MapObjectSprite } from '@open-northland/render';
import type { ChestKind } from '@open-northland/sim';
import { localizedMapText } from '../../../../game/map/strings.js';
import { button, element, setAttribute, setDisabled, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { currentLocale, formatMessage, mapTextLanguage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { NodeRange } from '../../layers/range.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { letterOf } from '../../shell/keys.js';
import type { ToolMouse } from '../../shell/mouse-line.js';
import { keepKeyboardOnPanel } from '../../shell/panel-keyboard.js';
import { seatColourName } from '../../shell/seat-ink.js';
import { depositAmounts, depositUnits, FISH_TINT, PLAIN_TINT, resourceTint } from './amounts.js';
import {
  type CatalogueEntry,
  categoryOf,
  defaultLevel,
  type LandscapeEntry,
  levelRange,
  rarelyPlaced,
} from './catalogue.js';
import { createEraseOptions } from './erase-options.js';
import { createEraseTool, type EraserOptions } from './erase-tool.js';
import { createFindFoot } from './find.js';
import { kindPickerKinds } from './kind-picker.js';
import type { ObjectsMap } from './map.js';
import { createPlaceOptions, type OwnerChoice } from './options.js';
import { createPicker } from './picker.js';
import { createPlaceTool, type Taken } from './place-tool.js';
import { createPresetArt } from './preset-art.js';
import { type PresetEntry, presetEntries, presetGrows, presetPickerKinds } from './presets.js';
import { createScatterOptions } from './scatter-options.js';
import { createScatterTool } from './scatter-tool.js';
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
const BUILT_TOOLS: ReadonlySet<ToolId> = new Set(['scatter', 'place', 'erase']);
/** „Rozmiar pędzla” of „Rozsiej” and „Rozmiar gumki” as the stage opens (UI.md "Tools"). Editor design
 *  values. */
const SCATTER_SIZE = 7;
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
}

export interface ObjectsStageDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly content: ObjectsContent;
  readonly map: ObjectsMap;
  readonly toast: (text: string) => void;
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
  const { catalogue } = content;
  const byName = new Map(
    catalogue.flatMap((entry) => (entry.thing === 'landscape' ? [[entry.kind.name, entry] as const] : [])),
  );
  const amounts = depositAmounts(model.main.terrain, catalogue);
  const root = element('div', 'editor-stage__body editor-objects');
  const first =
    catalogue.find((entry) => categoryOf(entry) === 'trees' && !rarelyPlaced(entry)) ?? catalogue[0];
  const presets = presetEntries(words, content.speciesLabel);
  const [firstPreset] = presets;
  if (first === undefined || firstPreset === undefined)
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
  let owner: number | null = null;
  let eraser: EraserOptions = { filter: 'all', size: ERASER_SIZE };
  let preset = firstPreset;
  let sowing: Omit<ScatterOptions, 'parts'> = {
    size: SCATTER_SIZE,
    density: DENSITY.initial,
    onlyWhereItGrows: true,
    mixedAges: false,
  };
  /** The parts „Skład” keeps on, by preset; every part until the author turns one off. */
  const partsOn = new Map<PresetEntry, ReadonlySet<number>>();
  const partsOf = (entry: PresetEntry): ReadonlySet<number> =>
    partsOn.get(entry) ?? new Set(entry.parts.length === 0 ? [0] : entry.parts.keys());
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
    kinds: kindPickerKinds(words, content.sprite),
    label: words.catalogue,
    onChoose(entry, remembered) {
      if (remembered) picker.remember(entry);
      select(entry);
    },
  });
  const options = createPlaceOptions({
    words,
    owners: () => ownerChoices(model, deps.map),
    chestReward: content.chestReward,
    onLevel(level) {
      keepLevel(chosen, level);
      show();
    },
    onOwner(next) {
      owner = next;
      show();
    },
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
  const presetPicker = createPicker({
    words,
    catalogue: presets,
    kinds: presetPickerKinds(
      words,
      createPresetArt({
        sprite: content.sprite,
        kinds,
        animal: content.animalPicture,
        fish: content.fishPicture,
      }),
    ),
    label: words.scatter.catalogue,
    onChoose(entry, remembered) {
      if (remembered) presetPicker.remember(entry);
      preset = entry;
      show();
      if (tool !== 'scatter') chooseTool('scatter');
    },
  });
  const scatterOptions = createScatterOptions(words, (next) => {
    const { parts, ...rest } = next;
    if (parts !== undefined) partsOn.set(preset, parts);
    sowing = { ...sowing, ...rest };
    show();
  });
  block.prepend(presetPicker.element);
  block.append(scatterOptions.element);
  const scatterTool = createScatterTool({
    words: deps.words,
    model,
    history: deps.history,
    grounds: content.grounds,
    kinds,
    sprite: content.sprite,
    map: deps.map,
    sowing: () => ({ entry: preset, options: { ...sowing, parts: partsOf(preset) } }),
    scatters: () => open && tool === 'scatter' && !deps.busy(),
    toast: deps.toast,
    seed: () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
  });
  const foot = createFindFoot({
    words,
    scope: () => model.main,
    kinds,
    labelOf: (kind: CensusKind) =>
      kind.thing === 'landscape'
        ? (byName.get(kind.name)?.label ?? kind.name)
        : kind.thing === 'herd'
          ? content.speciesLabel(kind.species)
          : words.shoal,
    map: deps.map,
  });
  root.append(foot.element);

  const placeTool = createPlaceTool({
    words,
    model,
    history: deps.history,
    grounds: content.grounds,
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
    placing: () => ({ entry: chosen, level: levelOf(chosen), owner: ownable(chosen) ? owner : null }),
    took(taken) {
      const entry = takenEntry(taken);
      if (entry === undefined) {
        const kind = taken.thing === 'landscape' ? taken.name : taken.thing === 'herd' ? taken.species : '';
        deps.toast(formatMessage(words.notOffered, { kind }));
        return;
      }
      if (taken.thing === 'landscape') keepLevel(entry, taken.level);
      if (taken.thing === 'shoal') keepLevel(entry, taken.count);
      if (taken.thing === 'landscape' && ownable(entry)) owner = taken.owner;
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

  /** The kind of the catalogue Alt + click took. */
  function takenEntry(taken: Taken): CatalogueEntry | undefined {
    if (taken.thing === 'landscape') return byName.get(taken.name);
    return catalogue.find((entry) =>
      taken.thing === 'herd'
        ? entry.thing === 'herd' && entry.species === taken.species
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
    picker.element.hidden = erasing || scattering;
    options.element.hidden = erasing || scattering;
    presetPicker.element.hidden = !scattering;
    scatterOptions.element.hidden = !scattering;
    eraseOptions.element.hidden = !erasing;
    picker.show(chosen, armed);
    options.show(chosen, levelOf(chosen), ownable(chosen) ? owner : null, armed);
    presetPicker.show(preset, scattering);
    scatterOptions.show(preset, { ...sowing, parts: partsOf(preset) }, presetGrows(preset.preset, kinds));
    eraseOptions.show(eraser);
    placeTool.refresh();
    eraseTool.refresh();
    scatterTool.refresh();
    showShoals();
  }
  /** While „Postaw” places the shoal or „Rozsiej” sows shoals, every shoal shows with its fish: the world
   *  draws them only as fish swimming, which a shoal of few fish hardly shows. */
  function showShoals(): void {
    const placing =
      open &&
      ((tool === 'place' && chosen.thing === 'shoal') ||
        (tool === 'scatter' && preset.preset.sows === 'shoals'));
    deps.map.marks.shoals(placing ? model.main.terrain.fish : null);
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
        const sized = (size: number) => Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, size + step));
        if (tool === 'erase') eraser = { ...eraser, size: sized(eraser.size) };
        else sowing = { ...sowing, size: sized(sowing.size) };
        show();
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
      if (tool === 'place') placeTool.arm();
      else if (tool === 'erase') eraseTool.refresh();
      else if (tool === 'scatter') scatterTool.refresh();
      else deps.map.setMouse(toolDown);
    },
    left() {
      // Another stage opening while this one was not open leaves that stage's mouse line alone.
      if (!open) return;
      open = false;
      foot.shown(false);
      showShoals();
      placeTool.release();
      eraseTool.refresh();
      scatterTool.refresh();
      deps.map.setMouse(null);
    },
    hover(node) {
      eraseTool.hover(node);
      scatterTool.hover(node);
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
      eraseTool.dispose();
      scatterTool.dispose();
      foot.dispose();
      picker.dispose();
      presetPicker.dispose();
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
