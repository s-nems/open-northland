import type { FootprintCell } from '@open-northland/data';
import type { GroundTable, GroupId, RuleId, Seat, TextId } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  type ErasedObjects,
  freeNodes,
  HERD_SIZE,
  type LandscapeKind,
  type LatticeNode,
  replaceObjects,
  type ScatterContent,
  type ScatterRefusal,
  setSize,
} from '@open-northland/editor/objects';
import { type ObjectMeasure, seatHoldings } from '@open-northland/editor/players';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import type { MapObjectSprite } from '@open-northland/render';
import type { ChestKind } from '@open-northland/sim';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { NodeRange } from '../../layers/range.js';
import { SHELL_GLYPH } from '../../shell/glyphs.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { brushStepOf, letterOf } from '../../shell/keys.js';
import type { ToolHint } from '../../shell/mouse-line.js';
import { keepKeyboardOnPanel } from '../../shell/panel-keyboard.js';
import { seatColourName } from '../../shell/seat-ink.js';
import { walkStripWithArrows } from '../../shell/strip-keys.js';
import type { Clothing } from '../../units/clothing.js';
import type { PlayerChoices } from '../players/choices.js';
import { depositAmounts, depositUnits, FISH_TINT, PLAIN_TINT, resourceTint } from './amounts.js';
import { type BrushSource, kindBrush, presetBrush } from './brush.js';
import {
  type CatalogueEntry,
  categoryOf,
  defaultLevel,
  type HerdEntry,
  type LandscapeEntry,
  levelRange,
  NATION_CATEGORIES,
  offered,
  ofNation,
  rarelyPlaced,
  type ShoalEntry,
} from './catalogue.js';
import type { ChestRewardName } from './chest-choices.js';
import { createEraseOptions } from './erase-options.js';
import { createEraseTool, type EraserOptions } from './erase-tool.js';
import { createFindFoot } from './find.js';
import { askAboutGroups } from './group-question.js';
import { createHiddenLine } from './hidden-line.js';
import { createSectionFolds } from './inspector/parts.js';
import { choiceCategory, type OwnedPicture, type PlaceChoice, placePickerKinds } from './kind-picker.js';
import type { ObjectsMap } from './map.js';
import { createPlaceOptions, type OwnerChoice } from './options.js';
import { createNationSwitch } from './owned/nations.js';
import { seatNaming } from './owned/placing.js';
import { createOwnedUnits, ownedCatalogue } from './owned/units.js';
import { createPicker } from './picker.js';
import { createPlaceTool, type Placing } from './place/place-tool.js';
import type { Taken } from './place/take.js';
import { createPresetArt } from './preset-art.js';
import { presetEntries } from './presets.js';
import { worldThings } from './replacing.js';
import { createScatterBlock } from './scatter-block.js';
import { scatterRefusalText } from './scatter-tool.js';
import { createSelectBlock } from './select/block.js';
import type { ObjectClipboard } from './select/clipboard.js';
import type { Thing } from './select/hit.js';
import { familyVariants, presetVariantsAt } from './variants.js';
import './objects.css';

/** The stage's tools, in their order, with their letters: the pointer first, which
 *  selects. */
export const TOOLS = [
  { id: 'pointer', key: 'Q' },
  { id: 'place', key: 'P' },
  { id: 'erase', key: 'E' },
] as const;
type ToolId = (typeof TOOLS)[number]['id'];
/** How „Postaw” places: one object a click, or a stroke of the brush. */
const MODES = ['single', 'brush'] as const;
type PlaceMode = (typeof MODES)[number];
/** The letters that take up „Postaw” placing singly and brushing, and that step to the next variant (with
 *  Shift, the one before). */
export const SINGLE_LETTER = 'p';
export const BRUSH_LETTER = 'b';
const VARIANT_LETTER = 'r';
export const VARIANT_KEY = 'R';
const SHIFT_KEY = 'Shift';
const LEFT_BUTTON = 0;
/** The keys that take the selection off the map, and the letters of the pointer's keys with Ctrl or
 *  Cmd: the clipboard's, the duplicate's and the whole map's. */
export const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);
export const SELECTION_LETTERS = { copy: 'c', cut: 'x', paste: 'v', duplicate: 'd', all: 'a' } as const;
/** „Rozmiar gumki” as the stage opens. An editor design value. */
const ERASER_SIZE = 5;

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
  /** What a chest of `kind` with contents type `contents` hands out, null for nothing. */
  readonly chestReward: (kind: ChestKind, contents: number) => ChestRewardName | null;
  /** The label of the landscape graphic of content index `index`, which the hex line names it by; null
   *  for one the catalogue lacks. */
  readonly graphicLabel: (index: number) => string | null;
  /** The name of the landscape graphic of content index `index`, as the terrain's dictionary holds it;
   *  null for none. */
  readonly graphicName: (index: number) => string | null;
  /** The cells a placement of the landscape graphic of content index `index` at `level` blocks or keeps
   *  clear, as steps from its node. */
  readonly graphicCells: (index: number, level: number) => readonly FootprintCell[];
  /** How far, in nodes, any landscape graphic's walk or build cells reach from its own node. */
  readonly landscapeReach: number;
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
  /** Paint the game's picture of a unit of `kind` and type `slug` as people `tribe` draws it into
   *  `image`, `boxPx` square: a building type, a trade, a vehicle type or the signpost; false where it has
   *  none. */
  readonly ownedPicture: OwnedPicture;
  /** Each people's type number by its slug. */
  readonly tribeTypes: ReadonlyMap<string, number>;
  /** The emblem of people `tribe`, null for one the content cannot draw. */
  readonly nationEmblem: (tribe: string) => HTMLElement | null;
  /** The levels the chain of house record `house` has, from the lowest. */
  readonly houseLevels: (house: string) => readonly number[];
  /** The landscape graphics the game builds as a line, one post a node, which a drag lays as a run. */
  readonly linePosts: ReadonlySet<string>;
  /** The ground cover a post stands over, taking it off its node, as the game clears it under a wall. */
  readonly wallCover: ReadonlySet<string>;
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
  /** The looks a people group may wear, which a person's „Strój” shows. */
  readonly clothing: Clothing;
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
  /** Open text `text`'s row in Teksty i pliki, leaving the way back here. */
  readonly openText: (text: TextId) => void;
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
  /** Esc with nothing of the tool's own left to undo: an armed tool goes down for the
   *  pointer. False where the pointer was chosen already. */
  putDown(): boolean;
  /** Whether the stage is open with a tool whose brush has a size, which the wheel may change. */
  brushed(): boolean;
  /** One step of that brush's size, larger (1) or smaller (-1), as `]` and `[` take. */
  resizeBrush(direction: 1 | -1): void;
  /** The nodes of the pointer's selection while the pointer is chosen, which F frames; else null. */
  framed(): NodeRange | null;
  /** The map's deposits and shoals with how much each holds, for „Zasoby złóż”. */
  readonly amounts: AmountSource;
  dispose(): void;
}

/**
 * The Obiekty stage: the pointer, which selects, „Postaw” and „Gumka”; the catalogue of the presets and
 * the content's kinds, which shows under the pointer's selection too, where a click on a kind takes up
 * „Postaw” with it; how „Postaw” places, singly or with the brush, and the options of the choice, and
 * for „Gumka” what it takes off and its width. Choosing a single kind places singly, a preset brushes;
 * P and B switch. What the author chooses, the catalogue's place among it, lives for the session; every
 * placement and every stroke is one undo step.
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
  // What „Postaw” places and Alt + click takes up; the whole catalogue names and selects what a map holds.
  const placeable = catalogue.filter(offered);
  const root = element('div', 'editor-stage__body editor-objects');
  const first =
    placeable.find((entry) => categoryOf(entry) === 'plants' && !rarelyPlaced(entry)) ?? placeable[0];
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
      putDown: () => false,
      brushed: () => false,
      resizeBrush: () => {},
      framed: () => null,
      amounts,
      dispose: () => {},
    };
  const presets = presetEntries(words, content.speciesLabel);
  const choices: readonly PlaceChoice[] = [...presets, ...placeable];
  const herdEntries = new Map(
    catalogue.flatMap((entry): [string, HerdEntry][] =>
      entry.thing === 'herd' ? [[entry.species, entry]] : [],
    ),
  );
  const shoalEntry = catalogue.find((entry): entry is ShoalEntry => entry.thing === 'shoal');

  /** What the author chose, for the session. */
  let tool: ToolId = 'pointer';
  let mode: PlaceMode = 'single';
  let open = false;
  /** Whether the catalogue shows under the properties of a selection; with nothing selected it always
   *  shows. */
  let shelfOpen = false;
  /** How far the catalogue's tiles were scrolled as the author left the stage. */
  let catalogueScroll = 0;
  /** How many things the pointer holds selected. */
  let selectedCount = 0;
  let chosen: PlaceChoice = first;
  /** Whether the author chose the armed kind himself, rather than a category or the nation switch. */
  let chosenByHand = false;
  /** Which of a preset's variants single placing shows, counted round the ones a node offers. */
  let variant = 0;
  /** The owner of a wall or a gate, null for „niczyje”, of a unit, and of a herd, null for wild. */
  let owner: number | null = null;
  let unitOwner: number | null = null;
  let herdOwner: number | null = null;
  /** „Zastępuj” of single placing: whether a click takes off whatever stands in the way of what it places. */
  let replace = true;
  // A closed player is not in the match, so a unit or a herd given to one would vanish from the view at once.
  const openSeats = (): number[] =>
    scope.script.seats.flatMap((entry) => (entry.control === 'none' ? [] : [entry.seat]));
  /** The owner a herd is placed for: the one chosen while the match holds it, else wild. */
  const herdOwnerNow = (): number | null =>
    herdOwner !== null && openSeats().includes(herdOwner) ? herdOwner : null;
  /** The owner a unit is placed for: the one chosen while the map lists it, else the lowest player. */
  const unitOwnerNow = (): number | null => {
    const seats = openSeats();
    return unitOwner !== null && seats.includes(unitOwner)
      ? unitOwner
      : seats.length === 0
        ? null
        : Math.min(...seats);
  };
  /** The owner a placement of `entry` takes: a wall's, a unit's, a herd's, none for the other kinds. */
  const ownerFor = (entry: CatalogueEntry): number | null =>
    entry.thing === 'owned'
      ? unitOwnerNow()
      : entry.thing === 'herd'
        ? herdOwnerNow()
        : ownable(entry)
          ? owner
          : null;
  let eraser: EraserOptions = { filter: 'all', size: ERASER_SIZE };
  /** The number last chosen for each kind: a landscape kind's level, a herd's size, a shoal's fish. */
  const levels = new Map<CatalogueEntry, number>();
  const levelOf = (entry: CatalogueEntry): number => levels.get(entry) ?? defaultLevel(entry);
  /** The level a click of single placing puts `entry` at: one animal of a herd, the kind's own else. */
  const placedLevelOf = (entry: CatalogueEntry): number =>
    entry.thing === 'herd' ? HERD_SIZE.least : levelOf(entry);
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
    // The pointer shows as the cursor it gives back, the other tools by their letters.
    if (id === 'pointer') icon.innerHTML = SHELL_GLYPH.pointer;
    else write(icon, key);
    const label = element('span', '');
    write(label, words.tools[id]);
    tile.append(icon, label);
    const keys =
      id === 'place'
        ? formatMessage(words.tools.placeKeys, {
            single: SINGLE_LETTER.toUpperCase(),
            brush: BRUSH_LETTER.toUpperCase(),
          })
        : formatMessage(id === 'pointer' ? words.tools.pointerKeys : words.tools.key, { key });
    setTip(tile, joinSentences(deps.words.shell, [words.tools[`${id}Tip`], keys]));
    tile.addEventListener('click', () => chooseTool(id));
    return { id, tile };
  });
  toolRow.append(...toolTiles.map(({ tile }) => tile));
  const toolRoving = rovingGrid(toolRow, (): GridLines => [toolTiles.map(({ tile }) => tile)]);

  // ---------- catalogue and options ----------
  const block = element('div', 'editor-objects__block');
  const kinds = new Map<string, LandscapeKind>(
    catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.kind] as const] : [],
    ),
  );
  /** The people of the player a unit is placed for. */
  const ownerTribe = (): string | undefined => {
    const seat = unitOwnerNow();
    return seat === null ? undefined : scope.script.seats.find((row) => row.seat === seat)?.tribe;
  };
  const nations = createNationSwitch(
    words.nations,
    deps.choices.tribes,
    content.nationEmblem,
    ownerTribe(),
    nationChanged,
  );
  const options = createPlaceOptions({
    words,
    owners: () => ownerChoices(scope, deps.map),
    chestReward: content.chestReward,
    // The options show only while a single kind is chosen.
    onLevel(level) {
      if (chosen.thing !== 'preset') keepLevel(chosen, level);
      show();
    },
    onOwner(next) {
      if (chosen.thing === 'owned') {
        unitOwner = next;
        followOwner();
      } else if (chosen.thing === 'herd') herdOwner = next;
      else owner = next;
      show();
    },
    onReplace(on) {
      replace = on;
      show();
    },
    starts: { placeStart: deps.placeStart, openPlayers: deps.openPlayers },
  });
  const picker = createPicker({
    words,
    catalogue: choices,
    owner: options.owner,
    narrow: {
      element: nations.element,
      offers: (entry) => entry.thing === 'preset' || ofNation(entry, nations.nation()),
      heads: (category) => NATION_CATEGORIES.has(category),
    },
    kinds: placePickerKinds(
      words,
      {
        sprite: content.sprite,
        owned: content.ownedPicture,
        animal: content.animalPicture,
        fish: content.fishPicture,
        emblem: content.nationEmblem,
      },
      createPresetArt({
        sprite: content.sprite,
        kinds,
        animal: content.animalPicture,
        fish: content.fishPicture,
      }),
      () => mode === 'brush',
      () => nations.nation(),
    ),
    label: words.catalogue,
    onChoose(entry, remembered) {
      // A kind of another people, from „Ostatnie”, takes the switch to its people.
      if (entry.thing === 'owned' && !ofNation(entry, nations.nation())) nations.pick(entry.tribe);
      // A category arms its first kind itself while „Postaw” is taken up, and only chooses it under the
      // pointer; every other choice is the author's and takes up „Postaw”.
      chosenByHand = remembered;
      if (remembered) picker.remember(entry);
      select(entry, remembered || tool === 'place');
    },
  });
  // „Pojedynczo” and „Pędzlem”, the way „Postaw” places, named by their own words, and „Ostatnie” on the
  // same line where it fits.
  const leadRow = element('div', 'editor-objects__lead');
  const modes = createSegmented(MODES, words.mode.label, (next) => pickMode(next));
  const syncModeKeys = walkStripWithArrows(modes.element);
  leadRow.append(modes.element, picker.recent);
  // The catalogue under its heading, which folds it under the properties of a selection.
  const shelf = element('div', 'editor-objects__shelf');
  const shelfHead = button('editor-objects__shelf-head');
  write(shelfHead, words.shelf.label);
  setTip(shelfHead, words.shelf.tip);
  shelfHead.addEventListener('click', () => {
    shelfOpen = !shelfOpen;
    layShelf();
  });
  shelf.append(shelfHead, leadRow, picker.element);
  const variantLine = element('p', 'editor-note editor-objects__variant');
  variantLine.setAttribute('aria-live', 'polite');
  const eraseOptions = createEraseOptions(words, (next) => {
    eraser = { ...eraser, ...next };
    show();
  });
  root.append(toolRow, block);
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
    isHeadquarters: deps.choices.isHeadquarters,
    erases: () => open && tool === 'erase' && !deps.busy(),
    // „Postaw” erases its own category under the right button: one node placing singly, the brush's
    // width with the brush. A pick armed over the brush takes the button; placing singly arms the map
    // itself, and any other pick puts it down.
    opposite: () => {
      if (!open || tool !== 'place' || deps.busy() || (mode === 'brush' && deps.map.armed())) return null;
      const size = mode === 'brush' ? scatter.optionsOf(brush).size : BRUSH_SIZE.least;
      return { filter: choiceCategory(chosen), size };
    },
    toast: deps.toast,
    keyboardBack: () => root.focus({ preventScroll: true }),
  });
  const fishingEntry = presets.find((entry) => entry.preset.sows === 'shoals');
  if (fishingEntry === undefined) throw new Error('objects stage: no fishing preset');
  const fishing = presetBrush(fishingEntry, words, kinds);
  /** What the brush sows of the choice; the reason a choice is placed singly only. */
  const brushOf = (choice: PlaceChoice): BrushSource | { readonly refusal: string } =>
    choice.thing === 'preset'
      ? presetBrush(choice, words, kinds)
      : kindBrush(choice, levelOf(choice), ownerFor(choice), words, fishing);
  /** The brush of the choice; one placed singly only never brushes, so it stands for none. */
  let brush: BrushSource = fishing;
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
    source: () => brush,
    scatters: () => open && tool === 'place' && mode === 'brush' && !deps.busy(),
    chose: () => show(),
  });
  /** What a stroke and a preset's variants read besides the map. */
  const sowingContent: ScatterContent = {
    grounds: content.grounds,
    kinds,
    free,
    stands: deps.map.walkable,
  };
  const thingOn = worldThings({
    scope,
    world: () => deps.map.world(),
    unitOfEntity: (id) => deps.map.unitOfEntity(id),
    graphicName: content.graphicName,
    graphicCells: content.graphicCells,
    reach: content.landscapeReach,
  });
  const folds = createSectionFolds();
  const ownedUnits = createOwnedUnits({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    choices: deps.choices,
    content,
    map: deps.map,
    thingOn,
    goodIcons: deps.goodIcons,
    folds,
    owners: () => ownerChoices(scope, deps.map).filter((owner) => !owner.closed),
    links: (unit) => selectBlock.links(unit),
    select: (id) => selectBlock.showThing({ kind: 'unit', id }),
    clothing: deps.clothing,
    openGroup: (id, at) => selectBlock.openGroup(id, at),
    move: (unit, to) => selectBlock.tool.moveTo({ kind: 'unit', id: unit.id }, to),
    openText: deps.openText,
  });
  const owned = ownedUnits.names;
  options.element.append(ownedUnits.placingKit.element);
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

  /** The family of the kind last asked for, read again only for another kind: the mouse line asks at
   *  every node the pointer crosses. */
  let familyRead: { readonly of: CatalogueEntry; readonly kinds: readonly CatalogueEntry[] } | null = null;
  const familyOf = (entry: CatalogueEntry): readonly CatalogueEntry[] => {
    if (familyRead?.of !== entry) familyRead = { of: entry, kinds: familyVariants(placeable, entry) };
    return familyRead.kinds;
  };
  /** The kinds single placing steps through on node `at`: a preset's that grow there, else the family of
   *  the kind chosen; or why the preset takes none there. */
  const variantsAt = (at: Tile | null): readonly CatalogueEntry[] | ScatterRefusal => {
    if (chosen.thing !== 'preset') return familyOf(chosen);
    return presetVariantsAt(
      { scope, content: sowingContent, byName, herds: herdEntries, shoal: shoalEntry },
      chosen,
      scatter.placingOptionsOf(brush, replace),
      at === null ? null : { hx: at.col, hy: at.row },
    );
  };
  /** A preset's variants as the pointer's node last offered them, which a node something stands on keeps
   *  showing, and the one shown. */
  let shownVariants: readonly CatalogueEntry[] = [];
  let shownVariant: CatalogueEntry | null = null;
  /** Whether the pointer's node offers the preset's variants; one that offers none shows no variant. */
  let offeredHere = true;
  /** What a click of single placing puts on node `at`, off the map with null. */
  const placingAt = (at: Tile | null): Placing => {
    if (chosen.thing !== 'preset')
      return {
        entry: chosen,
        level: placedLevelOf(chosen),
        owner: ownerFor(chosen),
        kit: ownedUnits.placingKit.of(chosen),
        refusal: null,
      };
    const found = variantsAt(at);
    const before = shownVariants;
    const offered = !('reason' in found);
    let refusal: string | null = null;
    if (offered) shownVariants = found;
    // A node something stands on keeps the variants shown before, whose kind says what stands there.
    else if (found.reason !== 'taken') refusal = scatterRefusalText(words, brush, found);
    if (shownVariants.length === 0) shownVariants = variantsOffMap();
    const entry = shownVariants[mod(variant, shownVariants.length)] ?? first;
    const listed =
      before.length === shownVariants.length && before.every((kind, at) => kind === shownVariants[at]);
    if (entry !== shownVariant || !listed || offered !== offeredHere) {
      shownVariant = entry;
      offeredHere = offered;
      showVariant();
    }
    return { entry, level: placedLevelOf(entry), owner: null, refusal };
  };
  /** A preset's variants off the map, which the ghost shows until the pointer finds the map. */
  const variantsOffMap = (): readonly CatalogueEntry[] => {
    const found = variantsAt(null);
    return 'reason' in found ? [] : found;
  };
  /** How many variants R steps through now. */
  const variantCount = (): number => {
    if (chosen.thing === 'preset') return shownVariants.length;
    const found = variantsAt(null);
    return 'reason' in found ? 1 : found.length;
  };
  /** R steps to the next variant, Shift + R to the one before: a preset's next kind shown, a kind's next
   *  picture, which the catalogue shows chosen. */
  const stepVariant = (by: 1 | -1): void => {
    if (variantCount() < 2) {
      deps.toast(words.variant.one);
      return;
    }
    if (chosen.thing === 'preset') {
      variant += by;
      placeTool.refresh();
      return;
    }
    const family = familyOf(chosen);
    const next = family[mod(family.indexOf(chosen) + by, family.length)];
    if (next === undefined) return;
    chosen = next;
    picker.reveal(next);
    show();
  };
  /** The line under the options that names the variant shown and the key that steps it. */
  const showVariant = (): void => {
    const count = variantCount();
    const shown = chosen.thing === 'preset' ? shownVariant : chosen;
    const offered = chosen.thing !== 'preset' || offeredHere;
    const showing = tool === 'place' && mode === 'single' && offered && count > 1 && shown !== null;
    setHidden(variantLine, !showing);
    if (!showing || shown === null) return;
    const family = chosen.thing === 'preset' ? shownVariants : familyOf(chosen);
    write(
      variantLine,
      formatMessage(words.variant.line, {
        at: family.indexOf(shown) + 1,
        count,
        kind: shown.label,
        key: VARIANT_KEY,
      }),
    );
  };
  const variantKeys = (): readonly ToolHint[] =>
    variantCount() < 2
      ? []
      : [
          {
            inputs: [
              { key: VARIANT_KEY },
              { joint: '/' },
              { key: SHIFT_KEY },
              { joint: '+' },
              { key: VARIANT_KEY },
            ],
            does: words.mouse.variants,
          },
        ];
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
    placing: placingAt,
    linePosts: content.linePosts,
    wallCover: content.wallCover,
    replaces: () => replace,
    thingOn,
    kinds,
    unitLabel: (unit) => (unit.kind === 'animal' ? content.speciesLabel(unit.species) : owned.unitName(unit)),
    replace({ cleared, step: name, unit, place, placed, failed }) {
      const step = { name, stage: 'objects' } as const;
      const commit = (chosen: ErasedObjects): void => {
        if (replaceObjects(model, deps.history, scope.subMap, chosen, step, place)) placed();
        else failed();
      };
      if (cleared.units.size === 0) {
        commit(cleared);
        return;
      }
      // A headquarters in place of its seat's own keeps that seat's start.
      const seat =
        unit?.kind === 'building' && deps.choices.isHeadquarters(unit.house, unit.level) ? unit.seat : null;
      askAboutGroups({
        words: deps.words,
        scope,
        objects: cleared,
        count: cleared.nodes.size + cleared.shoals.size + cleared.units.size,
        action: 'remove',
        whole: true,
        ...(seat === null ? {} : { keeps: new Set([seat]) }),
        isHeadquarters: deps.choices.isHeadquarters,
        scale: deps.map.scale(),
        confirmed: commit,
        closed: () => root.focus({ preventScroll: true }),
      });
    },
    keys: variantKeys,
    took(taken) {
      const entry = takenEntry(taken);
      if (entry?.thing === 'landscape' && entry.drawnAs !== null) {
        deps.toast(formatMessage(words.drawnAs, { kind: entry.label, good: entry.drawnAs }));
        return;
      }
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
      if (taken.thing === 'herd') herdOwner = taken.owner;
      if (taken.thing === 'owned' && taken.tribe !== '') nations.pick(taken.tribe);
      if (taken.thing === 'owned' && entry.thing === 'owned') ownedUnits.placingKit.take(entry, taken.kit);
      chosenByHand = true;
      picker.remember(entry);
      select(entry);
      picker.reveal(entry);
      deps.toast(formatMessage(words.picked, { kind: entry.label }));
    },
    putDown: () => chooseTool('pointer'),
  });

  // ---------- „Zaznacz” ----------
  const selectBlock = createSelectBlock({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    content,
    map: deps.map,
    clipboard: deps.clipboard,
    catalogue,
    kinds,
    owned: ownedUnits,
    folds,
    owners: () => ownerChoices(scope, deps.map),
    isHeadquarters: deps.choices.isHeadquarters,
    openGroup: deps.openGroup,
    openRule: deps.openRule,
    toast: deps.toast,
    // A link's pick armed from the properties takes the click a selection would.
    selects: () => open && tool === 'pointer' && !deps.busy() && !ownedUnits.peopleLinks.picking(),
    open: () => open,
    panel: root,
    changed(count) {
      selectedCount = count;
      layShelf();
    },
  });
  const selectTool = selectBlock.tool;
  block.append(
    selectBlock.element,
    shelf,
    variantLine,
    options.element,
    options.replace,
    eraseOptions.element,
    scatter.options,
  );

  /** The kind of the catalogue Alt + click took. */
  function takenEntry(taken: Taken): CatalogueEntry | undefined {
    if (taken.thing === 'landscape') return byName.get(taken.name);
    return catalogue.find((entry) =>
      taken.thing === 'herd'
        ? entry.thing === 'herd' && entry.species === taken.species
        : taken.thing === 'owned'
          ? entry.thing === 'owned' &&
            entry.kind === taken.kind &&
            entry.slug === taken.slug &&
            entry.tribe === taken.tribe
          : entry.thing === 'shoal',
    );
  }
  /** The tools, the catalogue and the options as the author's choices stand. */
  function show(): void {
    // Read before anything hides, as the page lets go of a control that hides.
    const held = document.activeElement;
    for (const { id, tile } of toolTiles) setAttribute(tile, 'aria-pressed', String(id === tool));
    toolRoving.rest();
    const placing = tool === 'place';
    const single = placing && mode === 'single';
    const brushing = placing && mode === 'brush';
    const kind = chosen.thing === 'preset' ? null : chosen;
    layShelf();
    setHidden(modes.element, !placing);
    // The options hold while placing singly, and while the brush sows a herd, whose size is the brush's.
    options.element.hidden = kind === null || !(single || (brushing && kind.thing === 'herd'));
    eraseOptions.element.hidden = tool !== 'erase';
    selectBlock.element.hidden = tool !== 'pointer';
    selectTool.refresh();
    selectBlock.marksAgain();
    picker.show(chosen, placing);
    const found = brushOf(chosen);
    if (!('refusal' in found)) brush = found;
    modes.update(
      {
        single: {
          label: words.mode.single,
          tooltip: formatMessage(words.mode.singleTip, { key: SINGLE_LETTER.toUpperCase() }),
        },
        brush:
          'refusal' in found
            ? { label: words.mode.brush, enabled: false, tooltip: found.refusal }
            : {
                label: words.mode.brush,
                tooltip: formatMessage(words.mode.brushTip, { key: BRUSH_LETTER.toUpperCase() }),
              },
      },
      mode,
    );
    syncModeKeys();
    if (kind !== null) options.show(kind, levelOf(kind), ownerFor(kind), single);
    options.showReplace(single ? replace : null);
    ownedUnits.placingKit.show(single ? kind : null);
    // The owner stands over the tiles, out of the options' block, and goes with the options.
    if (options.element.hidden) setHidden(options.owner, true);
    eraseOptions.show(eraser);
    placeTool.refresh();
    eraseTool.refresh();
    scatter.show(brushing);
    showVariant();
    showShoals();
    if (open) tellTool();
    // A control the tool took with it hands the keyboard to the tool's tile, never to the page.
    if (held instanceof HTMLElement && root.contains(held) && held.closest('[hidden]') !== null)
      toolTiles.find(({ id }) => id === tool)?.tile.focus({ preventScroll: true });
  }
  /** The catalogue as the tool and the selection stand: under the pointer whole while nothing is
   *  selected, and with a selection folded to its heading unless the author opened it, when the two share
   *  the block at a fixed split, so a change of the selection moves neither. */
  function layShelf(): void {
    const pointing = tool === 'pointer';
    const selecting = pointing && selectedCount > 0;
    const browsing = tool === 'place' || (pointing && (!selecting || shelfOpen));
    setHidden(shelf, tool === 'erase');
    setHidden(shelfHead, !selecting);
    setAttribute(shelfHead, 'aria-expanded', String(browsing));
    shelf.toggleAttribute('data-split', selecting && shelfOpen);
    // A selection's inspector takes the room: the foot leaves unless it is open, the heading grows slim.
    root.toggleAttribute('data-selecting', selecting);
    setHidden(picker.element, !browsing);
    setHidden(leadRow, !browsing);
  }
  /** The status bar names the tool armed, the pointer none. */
  function tellTool(): void {
    deps.map.tool(tool === 'pointer' ? null : tool === 'place' ? words.tools.place : words.tools.erase);
  }
  /** While „Postaw” places the shoal or brushes shoals, every shoal shows with its fish: the world draws
   *  them only as fish swimming, which a shoal of few fish hardly shows. */
  function showShoals(): void {
    const placing =
      open &&
      tool === 'place' &&
      ((mode === 'single' && chosen.thing === 'shoal') || (mode === 'brush' && scatter.sowsShoals()));
    deps.map.marks.shoals(placing ? scope.terrain.fish : null);
  }
  /** Whether the tool has a brush whose size steps: „Gumka”, and „Postaw” brushing. */
  function sized(): boolean {
    return tool === 'erase' || (tool === 'place' && mode === 'brush');
  }
  /** One step of the brush of the tool, larger (1) or smaller (-1), within its range. */
  function resizeBrush(direction: 1 | -1): void {
    const step = direction * BRUSH_SIZE.step;
    if (tool === 'place') scatter.resize(step);
    else
      eraser = { ...eraser, size: Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, eraser.size + step)) };
    show();
  }
  function chooseTool(id: ToolId): void {
    tool = id;
    if (open && !(id === 'place' && mode === 'single')) placeTool.release();
    show();
    if (id === 'place') picker.reveal(chosen);
    if (open && id === 'place' && mode === 'single') placeTool.arm();
  }
  /** „Postaw” places from now on as `next` says, taken up; a choice placed singly only refuses the brush,
   *  saying why where the author asked for it. Whether `next` took. */
  function chooseMode(next: PlaceMode, asked: boolean): boolean {
    const found = brushOf(chosen);
    const refused = next === 'brush' && 'refusal' in found;
    if (refused && asked) deps.toast(found.refusal);
    mode = refused ? 'single' : next;
    chooseTool('place');
    return !refused;
  }
  /** The way the author chose with the switch or P and B, which the catalogue's next choices keep; null
   *  until then, when a kind places singly and a mix with the brush. */
  let modePicked: PlaceMode | null = null;
  function pickMode(next: PlaceMode): void {
    if (chooseMode(next, true)) modePicked = next;
  }
  /** The nation switch follows the owner's people, unless the author chose the armed kind of a people
   *  himself: that kind stays what he chose, whoever owns it. */
  function followOwner(): void {
    if (chosenByHand && chosen.thing === 'owned' && chosen.tribe !== '') return;
    nations.follow(ownerTribe());
  }
  /** The nation switch moved: the people's art loads, the catalogue shows its kinds, and an armed kind of
   *  another people gives way to the same kind of this one, else the category's first. */
  function nationChanged(): void {
    const tribe = content.tribeTypes.get(nations.nation());
    if (tribe !== undefined) deps.map.prepareTribe(tribe);
    picker.refresh();
    if (chosen.thing !== 'owned' || ofNation(chosen, nations.nation())) return;
    const { kind, slug } = chosen;
    const same = catalogue.find(
      (entry) =>
        entry.thing === 'owned' &&
        entry.kind === kind &&
        entry.slug === slug &&
        ofNation(entry, nations.nation()),
    );
    const next = same ?? picker.firstOf(categoryOf(chosen));
    if (next !== undefined) select(next, tool === 'place');
  }
  /** Place `choice` from now on with „Postaw”, taken up where `arm` says, the way the author chose, or
   *  by its own: a single kind singly, a preset with the brush. */
  function select(choice: PlaceChoice, arm = true): void {
    chosen = choice;
    // A hero, a monster or a wonder of another people than the switch's needs that people's art.
    const tribe = choice.thing === 'owned' ? content.tribeTypes.get(choice.tribe) : undefined;
    if (tribe !== undefined) deps.map.prepareTribe(tribe);
    variant = 0;
    shownVariants = [];
    shownVariant = null;
    offeredHere = true;
    if (arm) chooseMode(modePicked ?? (choice.thing === 'preset' ? 'brush' : 'single'), false);
    else show();
  }

  keepKeyboardOnPanel(deps.map.canvas, root, () => open, lifetime.signal);
  // While brushing, Alt + click takes the kind of the object under the pointer, placed the way a
  // catalogue choice of it is.
  deps.map.canvas.addEventListener(
    'pointerup',
    (event) => {
      if (!open || tool !== 'place' || mode !== 'brush' || !event.altKey || event.button !== LEFT_BUTTON)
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
      if (change.parts.includes('seats')) followOwner();
      if (chosen.thing !== 'preset' && change.parts.some((part) => part === 'seats' || part === 'units'))
        options.show(chosen, levelOf(chosen), ownerFor(chosen), tool === 'place' && mode === 'single');
      return;
    }
    if (change.kind === 'fish' || (change.kind === 'nodes' && change.lane === 'objectType')) {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      changed = { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy };
      foot.changed(changed);
    }
    if (change.kind === 'fish') showShoals();
  });

  // Each tool's letter, and P and B the way „Postaw” places. R steps the variant single placing shows.
  // The brush size keys change the width of the brush of „Postaw” or „Gumka”. Ctrl + C, X and D copy,
  // cut and duplicate the selection of the pointer; Ctrl + V and Ctrl + A from any tool take up the
  // pointer and paste or select every object of the map.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!open || event.altKey || isFieldKey(event) || deps.busy()) return;
      if (event.ctrlKey || event.metaKey) {
        const letter = letterOf(event);
        const command = Object.entries(SELECTION_LETTERS).find(([, key]) => key === letter)?.[0];
        if (event.shiftKey || event.repeat || event.defaultPrevented || command === undefined) return;
        // The browser's own Ctrl + D would bookmark the page.
        event.preventDefault();
        if (command === 'paste' || command === 'all') {
          if (tool !== 'pointer') chooseTool('pointer');
          if (command === 'paste') selectTool.paste();
          else selectTool.selectAll();
        } else if (tool !== 'pointer') return;
        else if (command === 'copy') selectTool.copy();
        else if (command === 'cut') {
          if (selectTool.copy()) selectTool.remove();
        } else if (selectTool.copy()) selectTool.paste();
        return;
      }
      const step = brushStepOf(event);
      if (sized() && step !== null) {
        event.preventDefault();
        resizeBrush(step);
        return;
      }
      if (tool === 'pointer' && setSize(selectTool.selected()) > 0 && REMOVE_KEYS.has(event.key)) {
        event.preventDefault();
        selectTool.remove();
        return;
      }
      const letter = letterOf(event);
      if (letter === VARIANT_LETTER && tool === 'place' && mode === 'single') {
        event.preventDefault();
        stepVariant(event.shiftKey ? -1 : 1);
        return;
      }
      if (event.repeat || event.shiftKey) return;
      if (letter === SINGLE_LETTER || letter === BRUSH_LETTER) {
        event.preventDefault();
        pickMode(letter === BRUSH_LETTER ? 'brush' : 'single');
        return;
      }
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
      // The tab pressed again while the stage shows leaves the catalogue where it is.
      if (!open) picker.scrollTo(catalogueScroll);
      open = true;
      followOwner();
      foot.shown(true);
      showShoals();
      selectTool.refresh();
      selectBlock.marksAgain();
      if (tool === 'place' && mode === 'single') placeTool.arm();
      else if (tool === 'erase') eraseTool.refresh();
      else if (tool === 'place') scatter.refresh();
      tellTool();
    },
    left() {
      // Another stage opening while this one was not open leaves that stage's mouse line alone.
      if (!open) return;
      open = false;
      // Read while the stage still shows: a hidden list scrolls nowhere.
      if (!picker.element.hidden) catalogueScroll = picker.scrolled();
      foot.shown(false);
      showShoals();
      placeTool.release();
      selectTool.refresh();
      selectBlock.marksAgain();
      eraseTool.refresh();
      scatter.refresh();
      deps.map.setMouse(null);
      deps.map.tool(null);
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
      if (tool !== 'pointer') chooseTool('pointer');
      selectBlock.showThing(thing);
    },
    nameOf: (thing) => selectBlock.nameOf(thing),
    returned() {
      if (tool !== 'pointer') chooseTool('pointer');
      selectBlock.returned();
    },
    putDown() {
      if (tool === 'pointer') return false;
      chooseTool('pointer');
      return true;
    },
    brushed: () => open && sized(),
    resizeBrush,
    framed: () => (tool === 'pointer' ? selectTool.box() : null),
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
 *  colour; and whether an open player has nothing to start with, no unit. */
function ownerChoices(scope: MapScopeModel, map: ObjectsMap): readonly OwnerChoice[] {
  const { script } = scope;
  const holdings = seatHoldings(script.units);
  return [...script.seats]
    .sort((a, b) => a.seat - b.seat)
    .map((seat) => ({
      seat: seat.seat,
      colour: map.ownerColour(seat.seat),
      name: seatNaming(scope, seat.seat)?.name ?? seatColourName(seat.color),
      closed: seat.control === 'none',
      withoutStart: seat.control !== 'none' && !holdings.has(seat.seat),
    }));
}

/** `value` counted round `count`, never below 0. */
function mod(value: number, count: number): number {
  return ((value % count) + count) % count;
}
