import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { MapObjectSprite } from '@open-northland/render';
import type { ChestKind } from '@open-northland/sim';
import { localizedMapText } from '../../../../game/map/strings.js';
import { button, element, setAttribute, setDisabled, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { currentLocale, formatMessage, mapTextLanguage } from '../../../../i18n/index.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { NodeRange } from '../../layers/range.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { letterOf } from '../../shell/keys.js';
import type { ToolMouse } from '../../shell/mouse-line.js';
import { keepKeyboardOnPanel } from '../../shell/panel-keyboard.js';
import { seatColourName } from '../../shell/seat-ink.js';
import { depositAmounts, depositUnits, resourceTint } from './amounts.js';
import { type CatalogueEntry, defaultLevel } from './catalogue.js';
import { createPlaceOptions, type OwnerChoice } from './options.js';
import { createPicker } from './picker.js';
import { createPlaceTool, type ObjectsMap } from './place-tool.js';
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
const BUILT_TOOLS: ReadonlySet<ToolId> = new Set(['place']);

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
  /** An undo or a redo stepped through this stage: what it changed comes into view. */
  travelled(): void;
  /** The map's deposits and shoals with how much each holds, for „Zasoby złóż”. */
  readonly amounts: AmountSource;
  dispose(): void;
}

/**
 * The Obiekty stage (UI.md "Obiekty"): the four tool tiles, and for „Postaw” the catalogue of the
 * content's landscape objects with the options of the chosen kind. What the author chooses lives for the
 * session; every placement is one undo step.
 */
export function createObjectsStage(deps: ObjectsStageDeps): ObjectsStage {
  const { model, content } = deps;
  const words = deps.words.objects;
  const lifetime = new AbortController();
  const { catalogue } = content;
  const byName = new Map(catalogue.map((entry) => [entry.kind.name, entry]));
  const amounts = depositAmounts(model.main.terrain, catalogue);
  const root = element('div', 'editor-stage__body editor-objects');
  const first =
    catalogue.find((entry) => entry.kind.category === 'trees' && !entry.rarelyPlaced) ?? catalogue[0];
  if (first === undefined)
    return {
      element: root,
      opened: () => {},
      left: () => {},
      travelled: () => {},
      amounts,
      dispose: () => {},
    };

  /** What the mouse does on the stage with the tool put down. */
  const toolDown: ToolMouse = { left: words.mouse.toolDown, keys: [] };

  /** What the author chose, for the session. */
  let tool: ToolId | null = 'place';
  let open = false;
  let chosen: CatalogueEntry = first;
  let owner: number | null = null;
  /** The level last chosen for each kind. */
  const levels = new Map<CatalogueEntry, number>();
  const levelOf = (entry: CatalogueEntry): number => levels.get(entry) ?? defaultLevel(entry);
  const keepLevel = (entry: CatalogueEntry, level: number): void => {
    levels.set(entry, Math.min(entry.kind.highest, Math.max(1, level)));
  };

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
    sprite: content.sprite,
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
  block.append(picker.element, options.element);
  root.append(toolRow, block);

  const placeTool = createPlaceTool({
    words,
    model,
    history: deps.history,
    grounds: content.grounds,
    map: deps.map,
    sprite: content.sprite,
    labelOf: (name) => byName.get(name)?.label ?? name,
    amount: ({ entry, level }) =>
      entry.level.kind === 'amount'
        ? { value: depositUnits(entry.kind, level), tint: resourceTint(entry.level.goodId) }
        : null,
    toast: deps.toast,
    placing: () => ({ entry: chosen, level: levelOf(chosen), owner: chosen.kind.ownable ? owner : null }),
    took(name, level, takenOwner) {
      const entry = byName.get(name);
      if (entry === undefined) {
        deps.toast(formatMessage(words.notOffered, { kind: name }));
        return;
      }
      keepLevel(entry, level);
      if (entry.kind.ownable) owner = takenOwner;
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

  /** The tools, the catalogue and the options as the author's choices stand. */
  function show(): void {
    for (const { id, tile } of toolTiles) setAttribute(tile, 'aria-pressed', String(id === tool));
    toolRoving.rest();
    const armed = tool === 'place';
    picker.show(chosen, armed);
    options.show(chosen, levelOf(chosen), chosen.kind.ownable ? owner : null, armed);
    placeTool.refresh();
  }
  function chooseTool(id: ToolId): void {
    tool = id;
    show();
    if (open) placeTool.arm();
  }
  /** Place `entry` from now on, with „Postaw” on the map. */
  function select(entry: CatalogueEntry): void {
    chosen = entry;
    show();
    if (tool !== 'place') chooseTool('place');
  }

  keepKeyboardOnPanel(deps.map.canvas, root, () => open, lifetime.signal);
  // With the tool put down, Alt + click still takes the kind of the object under the pointer and so takes
  // the tool up again.
  deps.map.canvas.addEventListener(
    'pointerup',
    (event) => {
      if (!open || tool !== null || !event.altKey || event.button !== LEFT_BUTTON) return;
      const at = deps.map.nodeAt(event.clientX, event.clientY);
      if (at !== null) placeTool.takeAt(at, { alt: true, clientX: event.clientX, clientY: event.clientY });
    },
    { signal: lifetime.signal },
  );
  /** The nodes the last change of the map's objects touched, which an undo or a redo brings into view. */
  let changed: NodeRange | null = null;
  const stopListening = model.listen((change) => {
    if (change.kind !== 'nodes' || change.subMap !== null || change.lane !== 'objectType') return;
    const { minHx, maxHx, minHy, maxHy } = change.box;
    changed = { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy };
  });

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

  show();
  return {
    element: root,
    opened() {
      open = true;
      if (tool === 'place') placeTool.arm();
      else deps.map.setMouse(toolDown);
    },
    left() {
      // Another stage opening while this one was not open leaves that stage's mouse line alone.
      if (!open) return;
      open = false;
      placeTool.release();
      deps.map.setMouse(null);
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
      picker.dispose();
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
