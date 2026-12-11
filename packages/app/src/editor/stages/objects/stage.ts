import {
  type ChestKind,
  type FootprintCell,
  type MapNode,
  NEUTRAL_TINT,
  type Seat,
} from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  freeNodes,
  type LandscapeKind,
  type LevelDraw,
} from '@open-northland/editor/objects';
import type { ObjectMeasure } from '@open-northland/editor/players';
import { BRUSH_SIZE, steppedBrushSize } from '@open-northland/editor/terrain';
import type { GroundTable, GroupId, RuleId, TextId, UnitId } from '@open-northland/map-format';
import type { MapObjectSprite } from '@open-northland/render';
import type { GoodIconPainter } from '../../../hud/dom/good-art.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import { element, setHidden, setTip } from '../../../hud/dom/parts/dom.js';
import { pictureSlot } from '../../../hud/dom/static-picture.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { Tile } from '../../../view/picking.js';
import { LEFT_BUTTON } from '../../controls/pointer-buttons.js';
import { createBrushRows } from '../../controls/tool-card/brush-rows.js';
import { createToolCard } from '../../controls/tool-card/card.js';
import { switchRow } from '../../controls/tool-card/rows.js';
import type { AmountSource } from '../../layers/amounts.js';
import type { NodeRange } from '../../layers/range.js';
import { keepKeyboardOnPanel } from '../../shell/frame/panel-keyboard.js';
import type { PlayerChoices } from '../../units/choices.js';
import type { Clothing } from '../../units/clothing.js';
import { buildingSetNames } from '../../units/names.js';
import {
  depositAmounts,
  depositUnits,
  FISH_TINT,
  INFINITE_SYMBOL,
  PLAIN_TINT,
  resourceTint,
} from './amounts.js';
import { createCardSplit } from './card-split.js';
import type { AssortmentEntry } from './catalogue/assortments.js';
import {
  type CatalogueEntry,
  drawsLevel,
  entrySection,
  type HerdEntry,
  type LandscapeEntry,
  NATION_SECTIONS,
  offered,
  ofNation,
  type ShoalEntry,
} from './catalogue/entries.js';
import { createPeopleTiles, sameIdentity } from './catalogue/people.js';
import { createEraseOptions } from './erase/erase-options.js';
import { createEraseTool, type EraserOptions } from './erase/erase-tool.js';
import { createFindFoot } from './find.js';
import { createHiddenLine } from './hidden-line.js';
import { createSectionFolds } from './inspector/parts.js';
import type { ObjectsMap } from './map.js';
import type { ChestRewardName } from './options/chest-choices.js';
import { createKindSettings, isDepositChoice, ownerChoices } from './options/kind-settings.js';
import { createPlaceOptions } from './options/options.js';
import { createNationSwitch } from './owned/nations.js';
import { createPlacingKit } from './owned/placing-kit.js';
import { createPlacingLook } from './owned/placing-look.js';
import { createOwnedUnits, ownedCatalogue } from './owned/units.js';
import { createAssortmentArt } from './picker/assortment-art.js';
import {
  choiceSection,
  type HousePicture,
  type ListedChoice,
  type OwnedPicture,
  type PlaceChoice,
  placePickerKinds,
} from './picker/kind-picker.js';
import { createPicker } from './picker/picker.js';
import { createShelf } from './picker/shelf.js';
import { createPlaceTool, type Placing } from './place/place-tool.js';
import { askingReplacement } from './place/replacement.js';
import { type Taken, takenEntry } from './place/take.js';
import { createVariantStepper } from './place/variants.js';
import { worldThings } from './replacing.js';
import { assortmentBrush, assortmentSource, type BrushSource, kindBrush } from './scatter/brush.js';
import { createScatterBlock } from './scatter/scatter-block.js';
import { createSelectBlock } from './select/block.js';
import type { ObjectClipboard } from './select/clipboard.js';
import type { Thing } from './select/hit.js';
import { tintSamples } from './tint/samples.js';
import { createObjectTintOptions } from './tint/tint-options.js';
import { createObjectTintTool, type ObjectTintOptions } from './tint/tint-tool.js';
import { listenStageKeys, type PlaceMode, type ToolId } from './tools/keys.js';
import { createModeStrip } from './tools/mode-strip.js';
import { createToolRow } from './tools/tool-row.js';
import './objects.css';

/** The brush of „Barwa” as the stage opens: one object, as it colours things, not ground. An editor
 *  design value. */
const TINT_SIZE = 1;
/** „Zastępuj” as each way of placing starts with it: a click on a thing puts the new one in its place,
 *  and a stroke through a forest fills its gaps. Editor design values. */
const REPLACES: Readonly<Record<PlaceMode, boolean>> = { single: true, brush: false };
/** The key of „Zastępuj”, which finds the switch again. */
export const REPLACE_KEY = 'objects.replace';
/** The groups of the settings card, in the order every tool keeps: whose the thing is, what it is, how
 *  the tool lays it and where it may land, then what a stroke does in words. */
type CardGroup = 'owner' | 'properties' | 'placing' | 'where' | 'notes';

/** The single kind a choice is, null for a set, which places several. */
const kindOf = (choice: PlaceChoice): CatalogueEntry | null =>
  choice.thing === 'assortment' ? null : choice;

/** What the stage reads of the content and the view. */
export interface ObjectsContent {
  /** Every landscape kind of the content, in the catalogue's order. */
  readonly catalogue: readonly CatalogueEntry[];
  /** The sets of the catalogue's graphics, ours and the pack's lists', each part of a section in its order. */
  readonly sets: readonly AssortmentEntry[];
  /** The levels the pack's lists draw a graphic at, by its name, which „Losowo” of its level draws by. */
  readonly listedLevels: ReadonlyMap<string, readonly LevelDraw[]>;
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
  /** Paint the game's picture of a building standing as `house`, at its look's stage, into `image`,
   *  `boxPx` square; false for a house the content lacks or cannot draw. */
  readonly housePicture: HousePicture;
  /** Each people's type number by its slug. */
  readonly tribeTypes: ReadonlyMap<string, number>;
  /** The emblem of people `tribe`, null for one the content cannot draw. */
  readonly nationEmblem: (tribe: string) => HTMLElement | null;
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
  /** The game's vertex colour table, whose colours „Barwa” offers; empty when the content has none. */
  readonly tintPalette: readonly number[];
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
  /** The units the pointer's selection holds while the pointer is chosen; else none. */
  selectedUnits(): readonly UnitId[];
  /** The map's deposits and shoals with how much each holds, for „Zasoby złóż”. */
  readonly amounts: AmountSource;
  dispose(): void;
}

/**
 * The Obiekty stage: the pointer, which selects, „Postaw”, „Gumka” and „Barwa”; the catalogue of the sets and
 * the content's kinds, which shows under the pointer's selection too, where a click on a kind takes up
 * „Postaw” with it; and under the catalogue one card of settings for what is armed: whose it is, its own
 * properties, how „Postaw” places it, singly or with the brush, and where it may land, and for „Gumka”
 * and „Barwa” their own. Choosing a single kind places singly, a set brushes; P and B switch. What the
 * author chooses, the catalogue's place among it, lives for the session; every placement and every stroke
 * is one undo step.
 */
export function createObjectsStage(deps: ObjectsStageDeps): ObjectsStage {
  const { model, scope, content } = deps;
  const words = deps.words.objects;
  const lifetime = new AbortController();
  const setNames = buildingSetNames(
    deps.choices.buildingSets,
    (tribe) => deps.choices.name('tribe', tribe) ?? tribe,
    words.buildingSets,
  );
  const catalogue: readonly CatalogueEntry[] = [
    ...content.catalogue,
    ...ownedCatalogue(deps.choices, content, deps.words, setNames),
  ];
  const byName = new Map(
    catalogue.flatMap((entry) => (entry.thing === 'landscape' ? [[entry.kind.name, entry] as const] : [])),
  );
  const amounts = depositAmounts(scope.terrain, catalogue);
  // What „Postaw” places and Alt + click takes up; the whole catalogue names and selects what a map holds.
  const placeable = catalogue.filter(offered);
  const root = element('div', 'editor-stage__body editor-objects');
  const first = placeable.find((entry) => entrySection(entry) === 'plants') ?? placeable[0];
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
      selectedUnits: () => [],
      amounts,
      dispose: () => {},
    };
  const choices: readonly PlaceChoice[] = [...content.sets, ...placeable];
  const peopleTiles = createPeopleTiles(placeable, words.personTiles);
  /** A choice of the catalogue as „Postaw” places it: a tile of „Ludzie” its pick. */
  const placedChoice = (choice: ListedChoice): PlaceChoice =>
    choice.thing === 'tile' ? peopleTiles.pickOf(choice) : choice;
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
  /** How far the catalogue's tiles were scrolled as the author left the stage. */
  let catalogueScroll = 0;
  /** How many things the pointer holds selected. */
  let selectedCount = 0;
  let chosen: PlaceChoice = first;
  /** „Zastępuj” as the author left it for each way of placing: whether a click takes off whatever stands
   *  in the way of what it places, and whether a stroke sows over the landscape objects it passes. */
  const replaces: Record<PlaceMode, boolean> = { ...REPLACES };
  const settings = createKindSettings(scope);
  let eraser: EraserOptions = { filter: 'all', size: BRUSH_SIZE.initial };
  let tinting: ObjectTintOptions = { colour: NEUTRAL_TINT, size: TINT_SIZE };

  const tools = createToolRow(deps.words, (id) => chooseTool(id));

  // ---------- catalogue and options ----------
  const block = element('div', 'editor-objects__block');
  const kinds = new Map<string, LandscapeKind>([...byName].map(([name, entry]) => [name, entry.kind]));
  /** The levels „Losowo” draws `entry` at: as the pack's lists draw it, else every level alike. */
  const randomLevels = (entry: LandscapeEntry): readonly LevelDraw[] =>
    content.listedLevels.get(entry.kind.name) ??
    Array.from({ length: entry.kind.highest }, (_, at) => ({ level: at + 1, weight: 1 }));
  const nations = createNationSwitch(
    words.nations,
    deps.choices.tribes,
    content.nationEmblem,
    settings.ownerTribe(),
    nationChanged,
  );
  const options = createPlaceOptions({
    words,
    owners: () => ownerChoices(scope, model.meta.language, deps.map),
    chestReward: content.chestReward,
    // Level options show only while a single kind is chosen.
    onLevel(level) {
      const kind = kindOf(chosen);
      if (kind !== null) settings.keepLevel(kind, level);
      show();
    },
    onRandomLevel() {
      const kind = kindOf(chosen);
      if (kind !== null) settings.keepRandomLevel(kind);
      show();
    },
    onOwner(next) {
      settings.setOwner(chosen.thing, next);
      if (chosen.thing === 'owned') followOwner();
      show();
    },
    onInfinite(on) {
      settings.setInfinite(chosen, on);
      show();
    },
    starts: { placeStart: deps.placeStart, openPlayers: deps.openPlayers },
  });
  /** A tile's pick new to „Ostatnie” and not placed yet, which the next pick of the tile's lists takes the
   *  place of there: the author was on the way to another. */
  let passing: PlaceChoice | null = null;
  const pickerKinds = placePickerKinds(
    words,
    {
      sprite: content.sprite,
      owned: content.ownedPicture,
      house: content.housePicture,
      animal: content.animalPicture,
      fish: content.fishPicture,
      emblem: content.nationEmblem,
    },
    createAssortmentArt({
      sprite: content.sprite,
      kinds,
      animal: content.animalPicture,
      fish: content.fishPicture,
    }),
    () => mode === 'brush',
    () => nations.nation(),
    (set) => setNames.get(set) ?? set,
    peopleTiles,
  );
  const picker = createPicker<ListedChoice>({
    words,
    catalogue: peopleTiles.withTiles(choices),
    narrows: [
      {
        element: nations.element,
        offers: (entry) =>
          entry.thing === 'assortment' ||
          (entry.thing === 'tile' ? entry.tribe === nations.nation() : ofNation(entry, nations.nation())),
        heads: (section) => NATION_SECTIONS.has(section),
      },
    ],
    kinds: pickerKinds,
    label: words.catalogue,
    onChoose(listed, remembered) {
      const entry = placedChoice(listed);
      // A kind of another people, from „Ostatnie”, takes the switch to its people.
      if (entry.thing === 'owned' && !ofNation(entry, nations.nation())) nations.pick(entry.tribe);
      // A chip arms its first kind itself while „Postaw” is taken up, and only chooses it under the
      // pointer; every other choice is the author's and takes up „Postaw”.
      passing = null;
      if (remembered && picker.remember(entry) && listed.thing === 'tile') passing = entry;
      select(entry, remembered || tool === 'place');
    },
  });
  const folds = createSectionFolds();
  const placingKit = createPlacingKit({
    words: deps.words,
    folds,
    choices: deps.choices,
    goodIcons: deps.goodIcons,
    people: peopleTiles,
    choose(entry) {
      passing = picker.remember(entry, passing ?? undefined) ? entry : null;
      select(entry);
    },
  });
  const shelf = createShelf({
    words,
    picker,
    panel: root,
    tool: () => tool,
    selected: () => selectedCount,
  });
  const modes = createModeStrip(words, (next) => pickMode(next));
  const brushRows = createBrushRows(deps.words.shell.brush, { size: (size) => resizeTo(size) });
  const replace = switchRow(words.options.replace, words.options.replaceTip, REPLACE_KEY, (on) => {
    replaces[mode] = on;
    show();
  });
  const eraseOptions = createEraseOptions(
    words,
    new Set(catalogue.map(entrySection)),
    (next) => {
      eraser = { ...eraser, ...next };
      show();
    },
    lifetime.signal,
  );
  const tintOptions = createObjectTintOptions(
    deps.words,
    deps.tintPalette,
    // The owned kinds are read once the stage's owned units exist, at the first listing.
    tintSamples(scope, deps.content, kinds, (unit) => owned.kindOf(unit)),
    (next) => {
      tinting = { ...tinting, ...next };
      show();
    },
    () => tintTool.armSampler(),
  );
  // „Barwa” holds the palette's first tint until the author picks one, so a first stroke paints.
  tinting = { ...tinting, colour: tintOptions.first() };
  root.append(tools.element, block);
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
    // A drag of the right button under „Postaw” erases its own section: one node wide placing singly,
    // the brush's width with the brush. A pick armed over the brush takes the button; placing singly arms
    // the map itself, and any other pick puts it down.
    opposite: () => {
      if (!open || tool !== 'place' || deps.busy() || (mode === 'brush' && deps.map.armed())) return null;
      const size = mode === 'brush' ? scatter.optionsOf(brush).size : BRUSH_SIZE.least;
      return { filter: choiceSection(chosen), size };
    },
    putDown: () => chooseTool('pointer'),
    toast: deps.toast,
    keyboardBack: () => root.focus({ preventScroll: true }),
  });
  const tintTool = createObjectTintTool({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    map: deps.map,
    options: () => tinting,
    tints: () => open && tool === 'tint' && !deps.busy(),
    took(colour) {
      tinting = { ...tinting, colour };
      show();
    },
    sampled: (name) => tintOptions.showOn(name),
    began: (colour) => tintOptions.used(colour),
    toast: deps.toast,
  });
  const fishingSet = content.sets.find((entry) => entry.assortment.sowing.sows === 'shoals');
  const fishingBrush = fishingSet === undefined ? undefined : assortmentBrush(fishingSet, words);
  if (fishingBrush === undefined || 'refusal' in fishingBrush)
    throw new Error('objects stage: no fishing ground');
  const fishing: BrushSource = fishingBrush;
  /** The levels the brush sows a kind alone at: drawn as „Losowo” draws them, or the level chosen. */
  const brushLevels = (entry: CatalogueEntry): readonly LevelDraw[] | undefined => {
    if (!drawsLevel(entry)) return undefined;
    return settings.randomLevelOf(entry)
      ? randomLevels(entry)
      : [{ level: settings.levelOf(entry), weight: 1 }];
  };
  /** What the brush sows of the choice; the reason a choice is placed singly only. */
  const brushOf = (choice: PlaceChoice): BrushSource | { readonly refusal: string } =>
    choice.thing === 'assortment'
      ? assortmentBrush(choice, words)
      : kindBrush(
          choice,
          settings.levelOf(choice),
          settings.ownerOf(choice),
          words,
          fishing,
          brushLevels(choice),
        );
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
    replaces: () => replaces.brush,
    chose: () => show(),
  });
  const thingOn = worldThings({
    scope,
    world: () => deps.map.world(),
    unitOfEntity: (id) => deps.map.unitOfEntity(id),
    graphicName: content.graphicName,
    graphicCells: content.graphicCells,
    reach: content.landscapeReach,
  });
  const ownedUnits = createOwnedUnits({
    words: deps.words,
    model,
    scope,
    history: deps.history,
    choices: deps.choices,
    setNames,
    content,
    map: deps.map,
    thingOn,
    goodIcons: deps.goodIcons,
    folds,
    owners: () => ownerChoices(scope, model.meta.language, deps.map).filter((owner) => !owner.closed),
    links: (unit) => selectBlock.links(unit),
    select: (id) => selectBlock.showThing({ kind: 'unit', id }),
    clothing: deps.clothing,
    openGroup: (id, at) => selectBlock.openGroup(id, at),
    move: (unit, to) => selectBlock.tool.moveTo({ kind: 'unit', id: unit.id }, to),
    openText: deps.openText,
  });
  const owned = ownedUnits.names;
  const placingLook = createPlacingLook(
    { words: deps.words, choices: deps.choices, housePicture: content.housePicture },
    () => placeTool.refresh(),
  );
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

  const variants = createVariantStepper({
    words,
    placeable,
    first,
    // What a stroke and a set's draws read besides the map.
    sets: {
      scope,
      content: { grounds: content.grounds, kinds, free, stands: deps.map.walkable },
      byName,
      herds: herdEntries,
      shoal: shoalEntry,
    },
    chosen: () => chosen,
    options: (set) => scatter.placingOptionsOf(assortmentSource(set, words), replaces.single),
    source: (set) => assortmentSource(set, words),
    placedLevelOf: settings.placedLevelOf,
    single: () => tool === 'place' && mode === 'single',
    draws: () => chosen.thing === 'assortment' || (drawsLevel(chosen) && settings.randomLevelOf(chosen)),
    toast: deps.toast,
    stepped: () => placeTool.refresh(),
    stepTo(next) {
      chosen = next;
      picker.reveal(next);
      show();
    },
    seed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 0,
  });
  /** What a click of single placing puts on node `at`, off the map with null. */
  const placingAt = (at: Tile | null): Placing => {
    if (chosen.thing === 'assortment') {
      const placed = variants.placingAt(chosen, at);
      if (
        settings.infiniteOf(chosen) &&
        placed.entry.thing === 'landscape' &&
        placed.entry.level.kind === 'amount'
      ) {
        return { ...placed, level: placed.entry.kind.highest, infinite: true };
      }
      return placed;
    }
    const drawn =
      drawsLevel(chosen) && settings.randomLevelOf(chosen) && !settings.infiniteOf(chosen)
        ? variants.levelAt(randomLevels(chosen), at)
        : undefined;
    return {
      entry: chosen,
      level: drawn ?? settings.placedLevelOf(chosen),
      owner: settings.ownerOf(chosen),
      ...(settings.infiniteOf(chosen) ? { infinite: true } : {}),
      kit: placingKit.of(chosen),
      house: placingLook.of(chosen),
      refusal: null,
    };
  };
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
    amount: ({ entry, level, infinite }) => {
      if (entry.thing !== 'landscape')
        return { text: String(level), tint: entry.thing === 'shoal' ? FISH_TINT : PLAIN_TINT };
      return entry.level.kind === 'amount'
        ? {
            text: infinite === true ? INFINITE_SYMBOL : String(depositUnits(entry.kind, level)),
            tint: resourceTint(entry.level.goodId),
          }
        : null;
    },
    toast: deps.toast,
    placing: placingAt,
    linePosts: content.linePosts,
    wallCover: content.wallCover,
    replaces: () => replaces.single,
    thingOn,
    kinds,
    unitLabel: (unit) => (unit.kind === 'animal' ? content.speciesLabel(unit.species) : owned.unitName(unit)),
    replace: askingReplacement({
      words: deps.words,
      model,
      scope,
      history: deps.history,
      isHeadquarters: deps.choices.isHeadquarters,
      scale: () => deps.map.scale(),
      keyboardBack: () => root.focus({ preventScroll: true }),
    }),
    keys: () => variants.keys(),
    took,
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
    owners: () => ownerChoices(scope, model.meta.language, deps.map),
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
      shelf.lay();
    },
  });
  const selectTool = selectBlock.tool;
  const card = createToolCard<CardGroup>([
    { id: 'owner', caption: null, parts: [options.owner] },
    {
      id: 'properties',
      caption: words.card.properties,
      fills: [tintOptions.element],
      parts: [
        options.element,
        placingLook.element,
        placingKit.element,
        scatter.parts.mixedAges,
        eraseOptions.filter,
        tintOptions.element,
      ],
    },
    {
      id: 'placing',
      caption: words.card.placing,
      parts: [modes.element, brushRows.size, scatter.parts.density, scatter.parts.mix],
    },
    { id: 'where', caption: words.card.where, parts: [replace.row, scatter.parts.onlyWhere] },
    { id: 'notes', caption: null, parts: [eraseOptions.note, tintOptions.note] },
  ]);
  card.element.classList.add('editor-objects__card');
  card.under.append(variants.element);
  block.append(
    selectBlock.element,
    shelf.element,
    createCardSplit(words.cardSplit, block, card.element),
    card.element,
  );

  /** The title of the card for `choice`: its name, a person of a tile's lists under the tile's. */
  const titleOf = (choice: PlaceChoice): string =>
    (choice.thing === 'owned' ? choice.person?.picked : undefined) ?? choice.label;
  /** The choice the card's head pictures, so the picture is drawn once a choice. */
  let pictured: PlaceChoice | null = null;
  /** The card's head: what „Postaw” has armed, with its picture and its place in the catalogue, or the
   *  tool by its name. */
  function showHead(): void {
    if (tool !== 'place') {
      pictured = null;
      setHidden(card.art, true);
      card.name({ title: tool === 'pointer' ? '' : words.tools[tool], kind: null });
      return;
    }
    const place = words.sections[choiceSection(chosen)].label;
    card.name({
      title: titleOf(chosen),
      kind: chosen.thing === 'assortment' ? formatMessage(words.card.set, { place }) : place,
    });
    setHidden(card.art, false);
    if (pictured === chosen) return;
    pictured = chosen;
    const image = pictureSlot();
    card.art.replaceChildren(image);
    void pickerKinds.look.paint(chosen, image).then((drawn) => {
      if (!drawn) image.replaceWith(element('span', 'editor-objects__blank', GLYPH.star));
    });
  }
  /** The properties of the choice as „Postaw” holds them, and the groups they leave empty hidden. */
  function showProperties(): void {
    const placing = tool === 'place';
    const single = placing && mode === 'single';
    const kind = kindOf(chosen);
    // The properties hold while placing singly, and while the brush sows a herd, whose size is the
    // brush's, or a kind at a level it draws or is given; a set of deposits has one of its own.
    const held =
      placing && kind !== null && (single || kind.thing === 'herd' || drawsLevel(kind)) ? kind : null;
    if (held !== null)
      options.show(held, {
        level: settings.levelOf(held),
        owner: settings.ownerOf(held),
        placing: mode,
        infinite: settings.infiniteOf(held),
        random: drawsLevel(held) ? settings.randomLevelOf(held) : null,
      });
    else if (placing && kind === null && isDepositChoice(chosen))
      options.showInfiniteOnly(settings.infiniteOf(chosen), mode);
    if (held === null) setHidden(options.owner, true);
    if (held === null && !(placing && kind === null && isDepositChoice(chosen)))
      setHidden(options.element, true);
    card.lay();
  }

  /** Alt + click took the object standing on a node: its kind is chosen, with its level and owner. */
  function took(taken: Taken): void {
    const entry = takenEntry(catalogue, byName, taken, words);
    if ('refusal' in entry) {
      deps.toast(entry.refusal);
      return;
    }
    settings.take(taken, entry);
    if (taken.thing === 'owned') takePeople(taken);
    if (taken.thing === 'owned' && entry.thing === 'owned') {
      placingKit.take(entry, taken.kit);
      if (taken.house !== undefined) placingLook.take(entry, taken.house);
    }
    passing = null;
    picker.remember(entry);
    select(entry);
    picker.reveal(entry);
    deps.toast(formatMessage(words.picked, { kind: entry.label }));
  }
  /** The tools, the catalogue and the card as the author's choices stand. */
  function show(): void {
    // Read before anything hides, as the page lets go of a control that hides.
    const held = document.activeElement;
    tools.show(tool);
    const placing = tool === 'place';
    const single = placing && mode === 'single';
    const brushing = placing && mode === 'brush';
    const kind = kindOf(chosen);
    shelf.lay();
    selectBlock.element.hidden = tool !== 'pointer';
    selectTool.refresh();
    selectBlock.marksAgain();
    picker.show(chosen, placing);
    const found = brushOf(chosen);
    brush = 'refusal' in found ? fishing : found;
    setHidden(card.element, tool === 'pointer');
    // Without the catalogue beside it the card takes the block's height.
    card.element.toggleAttribute('data-alone', !placing);
    showHead();
    card.caption(
      'properties',
      placing ? words.card.properties : tool === 'erase' ? words.eraser.filter : null,
    );
    card.caption('placing', placing ? words.card.placing : words.card.brush);
    placingKit.show(single ? kind : null);
    placingLook.show(single ? kind : null);
    eraseOptions.show(tool === 'erase' ? eraser : null);
    tintOptions.show(tool === 'tint' ? tinting : null);
    setHidden(modes.element, !placing);
    modes.show(mode, 'refusal' in found ? found.refusal : null);
    setHidden(brushRows.size, !sized());
    brushRows.show(brushSize());
    // A click replaces whatever is in its way; a stroke only landscape objects, and herds and shoals
    // sow free ground alone.
    setHidden(replace.row, !(single || (brushing && brush.sowing.sows === 'landscape')));
    replace.control.update(replaces[mode], true);
    replace.hint(brushing ? words.card.replaceLandscape : words.card.replaceAll);
    setTip(replace.control.element, brushing ? words.scatter.replaceTip : words.options.replaceTip);
    // The brush tool chosen refreshes after the ones put away, which clear the outline they share.
    const brushTool = tool === 'erase' ? eraseTool : tool === 'tint' ? tintTool : null;
    placeTool.refresh();
    if (brushTool !== eraseTool) eraseTool.refresh();
    if (brushTool !== tintTool) tintTool.refresh();
    scatter.show(brushing);
    brushTool?.refresh();
    variants.show();
    showProperties();
    showShoals();
    if (open) tellTool();
    // A control the tool took with it hands the keyboard to the tool's tile, never to the page.
    if (held instanceof HTMLElement && root.contains(held) && held.closest('[hidden]') !== null)
      tools.focus(tool);
  }
  /** The status bar names the tool armed, the pointer none. */
  function tellTool(): void {
    deps.map.tool(tool === 'pointer' ? null : words.tools[tool]);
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
  /** Whether the tool has a brush whose size steps: „Gumka”, „Barwa”, and „Postaw” brushing. */
  function sized(): boolean {
    return tool === 'erase' || tool === 'tint' || (tool === 'place' && mode === 'brush');
  }
  /** The size of the tool's brush: each tool keeps its own, as each does another job. */
  function brushSize(): number {
    return tool === 'place' ? scatter.size() : tool === 'tint' ? tinting.size : eraser.size;
  }
  function resizeTo(size: number): void {
    if (tool === 'place') scatter.resizeTo(size);
    else if (tool === 'tint') tinting = { ...tinting, size };
    else eraser = { ...eraser, size };
    show();
  }
  /** One step of the brush of the tool, larger (1) or smaller (-1), within its range. */
  function resizeBrush(direction: 1 | -1): void {
    resizeTo(steppedBrushSize(brushSize(), direction));
  }
  function chooseTool(id: ToolId): void {
    tool = id;
    if (id !== 'tint') tintTool.putSamplerAway();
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
   *  until then, when a kind places singly and a set with the brush. */
  let modePicked: PlaceMode | null = null;
  function pickMode(next: PlaceMode): void {
    if (chooseMode(next, true)) modePicked = next;
  }
  /** The nation switch hears the owner's people, which it follows while it stands on the owner's own. */
  function followOwner(): void {
    nations.follow(settings.ownerTribe());
  }
  /** The nation switch after Alt + click took a unit, its owner already the chosen one: a person or a
   *  vehicle of its owner's own people stands it there, another of a people on that people; a building
   *  on the people of its set, and a monster, of no people, leaves it. */
  function takePeople(taken: Extract<Taken, { thing: 'owned' }>): void {
    if (taken.kind === 'monster' || taken.tribe === '') return;
    followOwner();
    const ownUnit = taken.kind === 'person' || taken.kind === 'vehicle';
    if (ownUnit && taken.tribe === settings.ownerTribe()) nations.pickOwn();
    else nations.pick(taken.tribe);
  }
  /** The nation switch moved: the people's art loads, the catalogue shows its kinds, and an armed kind of
   *  another people gives way to the same kind of this one, else the first of its section. */
  function nationChanged(): void {
    const tribe = content.tribeTypes.get(nations.nation());
    if (tribe !== undefined) deps.map.prepareTribe(tribe);
    picker.refresh();
    const nation = nations.nation();
    if (chosen.thing !== 'owned' || ofNation(chosen, nation)) return;
    const { kind, slug, person } = chosen;
    const same = placeable.find(
      (entry) =>
        entry.thing === 'owned' &&
        entry.kind === kind &&
        ofNation(entry, nation) &&
        (person === null
          ? entry.slug === slug
          : entry.person !== null && sameIdentity(entry.person.identity, person.identity)),
    );
    // A person this people lacks gives way to what its tile of his places.
    const tile =
      person === null || person.tile === null ? undefined : peopleTiles.tileAt(nation, person.tile);
    const next =
      same ??
      (tile === undefined ? undefined : peopleTiles.pickOf(tile)) ??
      picker.firstOf(entrySection(chosen));
    if (next !== undefined) select(placedChoice(next), tool === 'place');
  }
  /** Place `choice` from now on with „Postaw”, taken up where `arm` says, the way the author chose, or
   *  by its own: a single kind singly, a set with the brush. */
  function select(choice: PlaceChoice, arm = true): void {
    chosen = choice;
    // A person picked on his tile, by its list, search, „Ostatnie”, the nation switch or Alt + click,
    // shows on it from now on and fits the kit the tile's persons share.
    const repicked = peopleTiles.pick(choice);
    if (repicked !== undefined) {
      picker.redraw(repicked);
      if (choice.thing === 'owned') placingKit.repicked(choice);
    }
    // A hero, a monster or a building of another people than the switch's needs that people's art; a
    // building draws as the people of its house record.
    const people =
      choice.thing !== 'owned'
        ? undefined
        : choice.house === null
          ? choice.tribe
          : deps.choices.houseTribe(choice.house);
    const tribe = people === undefined ? undefined : content.tribeTypes.get(people);
    if (tribe !== undefined) deps.map.prepareTribe(tribe);
    variants.reset();
    if (arm) chooseMode(modePicked ?? (choice.thing === 'assortment' ? 'brush' : 'single'), false);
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
      passing = null;
      const before = units;
      units = scope.script.units;
      changed = movedUnits(before, units) ?? changed;
      // A change of the seats shows or hides units that did not move, and a change of the seats or their
      // headquarters changes the owners „Postaw” offers, also while another stage is open.
      foot.changed(null);
      hidden.show(scope.script);
      if (change.parts.includes('seats')) followOwner();
      if (change.parts.some((part) => part === 'seats' || part === 'units')) showProperties();
      return;
    }
    if (
      change.kind === 'fish' ||
      (change.kind === 'nodes' && (change.lane === 'objectType' || change.lane === 'objectTint'))
    ) {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      changed = { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy };
      // A tint changes no kind and no count.
      if (change.kind === 'fish' || change.lane === 'objectType') {
        foot.changed(changed);
        tintOptions.kindsChanged(change.box);
        variants.drawAgain();
      }
    }
    if (change.kind === 'fish') showShoals();
  });

  listenStageKeys(
    {
      listens: () => open && !deps.busy(),
      tool: () => tool,
      mode: () => mode,
      chooseTool,
      selection: selectTool,
      sized,
      resizeBrush,
      stepVariant: (by) => variants.step(by),
      pickMode,
    },
    lifetime.signal,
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
      else if (tool === 'tint') tintTool.refresh();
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
      tintTool.refresh();
      scatter.refresh();
      deps.map.setMouse(null);
      deps.map.tool(null);
    },
    hover(node) {
      eraseTool.hover(node);
      tintTool.hover(node);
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
    selectedUnits: () => (tool === 'pointer' ? [...selectTool.selected().units] : []),
    amounts,
    dispose() {
      lifetime.abort();
      stopListening();
      placeTool.dispose();
      selectTool.dispose();
      eraseTool.dispose();
      tintTool.dispose();
      scatter.dispose();
      foot.dispose();
      picker.dispose();
    },
  };
}

/** The nodes of the units one list holds and the other does not, or null where both hold the same. */
function movedUnits(before: readonly MapNode[], after: readonly MapNode[]): NodeRange | null {
  const held = new Set(before);
  const kept = new Set(after);
  let box: NodeRange | null = null;
  const grow = (unit: MapNode): void => {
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
