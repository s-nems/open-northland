import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type GroundTable, MAX_FISH_SWARMS, MAX_LONG_LIST_ENTRIES } from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import {
  type CatalogueText,
  IN_SET,
  type MapModel,
  type MapScopeModel,
  NO_OBJECT,
  NO_OWNER,
} from '@open-northland/editor/model';
import {
  type ErasedObjects,
  EVERY_OBJECT,
  type FreeNodes,
  type GroundCover,
  type HerdRefusal,
  herdNodes,
  herdRefusal,
  type LandscapeKind,
  type LandscapeRefusal,
  type LatticeNode,
  landscapeRefusal,
  landscapeRefusals,
  type NewOwnedUnit,
  NO_COVER,
  placeAnimals,
  placeLandscapeObject,
  placeLandscapeObjects,
  placePeople,
  placeShoal,
  type ShoalRefusal,
  shoalRefusal,
  shownUnits,
  unitNodes,
} from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import { components } from '@open-northland/sim';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import {
  createLineTool,
  type LineNode,
  type LinePreviewNode,
  type LineTool,
} from '../../../../view/placement/line-tool.js';
import type { MapPress } from '../../shell/armed.js';
import { ESCAPE_KEY } from '../../shell/keys.js';
import type { ToolHint } from '../../shell/mouse-line.js';
import { PREVIEW_UNIT_ID } from '../../view/unit-preview.js';
import { PLAIN_TINT } from './amounts.js';
import type { CatalogueEntry, LandscapeEntry, OwnedEntry } from './catalogue.js';
import { type GhostView, textureOf } from './ghost.js';
import type { ObjectsMap } from './map.js';
import type { SownMark } from './marks.js';
import type { OwnedPlacing } from './owned/placing.js';
import type { PersonKit } from './owned/placing-kit.js';
import { squadPlanner } from './owned/squad.js';
import {
  groundWalks,
  NO_UNITS,
  NOTHING_CLEARED,
  type Replaced,
  replacedOf,
  replacedWords,
  type ThingOn,
  unitsOnNode,
  withThing,
} from './replacing.js';

/** What Alt + click took off a node: a landscape object with its level and owner, a shoal with its fish,
 *  or an animal's species and owner, null for wild. */
export type Taken =
  | {
      readonly thing: 'landscape';
      readonly name: string;
      readonly level: number;
      readonly owner: number | null;
    }
  | { readonly thing: 'shoal'; readonly count: number }
  | { readonly thing: 'herd'; readonly species: string; readonly owner: number | null }
  | {
      readonly thing: 'owned';
      readonly kind: OwnedEntry['kind'];
      readonly slug: string;
      readonly tribe: string;
      readonly owner: number | null;
      /** A person's kit, which people placed of his kind take. */
      readonly kit?: PersonKit | undefined;
    };

/** What one click of „Postaw” places on a node: the kind, its level and its owner, a person's kit, and
 *  why what the author chose takes nothing there before the node's own rules ask, null where it takes
 *  this kind. */
export interface Placing {
  readonly entry: CatalogueEntry;
  readonly level: number;
  readonly owner: number | null;
  readonly kit?: PersonKit | undefined;
  readonly refusal: string | null;
}

export interface PlaceToolDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly grounds: GroundTable;
  /** Which nodes are free for a landscape object, the answer „Rozsiej” sows by too. */
  readonly free: FreeNodes;
  /** How a building, a person, a vehicle or a signpost is put on the map. */
  readonly owned: OwnedPlacing;
  /** The kind of an owned unit standing on node `(hx, hy)` of the documents, as the catalogue lists it:
   *  its kind, slug and owner; null for none. */
  readonly ownedAt: (hx: number, hy: number) => Omit<Extract<Taken, { thing: 'owned' }>, 'thing'> | null;
  readonly map: ObjectsMap;
  /** The sprite the map's loader gives a kind at a level. */
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  /** The label of the kind of a graphic name, the graphic name itself where the catalogue lacks it. */
  readonly labelOf: (name: string) => string;
  /** The amount a deposit of the placing's kind holds at its level, as the game sizes it, with its
   *  resource's tint; null for a kind that is no deposit. */
  readonly amount: (placing: Placing) => GhostView['amount'];
  readonly toast: (text: string) => void;
  /** What a click on node `at` places, or with null what the ghost shows off the map. */
  readonly placing: (at: Tile | null) => Placing;
  /** The landscape graphics the game builds as a line, one post a node, which a drag lays as a run. */
  readonly linePosts: ReadonlySet<string>;
  /** The ground cover a post stands over, taking it off its node, as the game clears it under a wall. */
  readonly wallCover: GroundCover;
  /** Whether „Zastępuj” is on: a click takes off whatever stands in the way of what it places. */
  readonly replaces: () => boolean;
  /** What of the documents takes a node in the world the view shows. */
  readonly thingOn: ThingOn;
  /** Every landscape kind of the content by name, whose category the words of a replacement count. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** A unit by the game's name for what it is. */
  readonly unitLabel: (unit: Unit) => string;
  /** Run `replacement`'s placement and take off what it clears as one undo step, asking first where a
   *  unit goes as „Gumka” asks. */
  readonly replace: (replacement: Replacement) => void;
  /** The keys of what the author chose besides the tool's own, as the variants'. */
  readonly keys: () => readonly ToolHint[];
  /** Alt + click took the object standing on a node. */
  readonly took: (taken: Taken) => void;
  /** Esc put the tool down: the pointer takes over. */
  readonly putDown: () => void;
}

/** Whether `entry` is a person's kind, which a drag lays as a squad. */
const isPerson = (entry: CatalogueEntry): entry is OwnedEntry =>
  entry.thing === 'owned' && entry.kind === 'person';
const isSignpost = (entry: CatalogueEntry): boolean => entry.thing === 'owned' && entry.kind === 'signpost';
const nodeOf = (at: Tile): LatticeNode => ({ hx: at.col, hy: at.row });

/** The keys the mouse line names for taking a kind, for a straight run and for taking a run back, as the
 *  keyboard prints them. */
const ALT_KEY = 'Alt';
const SHIFT_KEY = 'Shift';
const ESC_KEY = 'Esc';

/** How far apart the game keeps a player's signposts, in hexes. */
const SIGNPOST_SPACING_NODES = components.SIGNPOST_SPACING_NODES;

/** The most steps a run takes from its press: a drag across the view at the scale it opens at. An editor
 *  design value; the game's own wall line, which builders raise, takes twenty. */
const RUN_MOST_STEPS = 64;

/** What a press of a kind the game builds as a line lays: the placing it read at the press, the game's
 *  line tool started there, and the node the pointer is on. */
interface Run {
  readonly placing: Placing & { readonly entry: LandscapeEntry };
  readonly line: LineTool;
  /** Why node `at` takes no post of the run, null where it takes one. */
  readonly refusal: (at: LineNode) => string | null;
  to: Tile;
}

type Unit = MapModel['main']['script']['units'][number];

/** A trial of an owned unit on a node for the chosen kind and owner, with „Zastępuj” on or off: why it
 *  would not stand there, null where it would, what it takes off to stand there, and the unit a click
 *  places, shown before it is placed. */
interface OwnedTried {
  readonly script: object;
  readonly entry: OwnedEntry;
  readonly owner: number | null;
  readonly kit: PersonKit | undefined;
  readonly at: Tile;
  readonly replace: boolean;
  readonly refusal: string | null;
  readonly cleared: ErasedObjects;
  readonly unit: NewOwnedUnit | null;
  readonly shown: Unit | null;
}

/** What a click places on a node: why nothing (null where it places), the ground cover the landscape
 *  object takes off its own node, what else „Zastępuj” takes off in the same step, and the words of all
 *  it stands in place of, null for nothing. */
interface Trial {
  readonly refusal: string | null;
  readonly cover: GroundCover;
  readonly cleared: ErasedObjects;
  readonly replaced: { readonly text: string; readonly warns: boolean } | null;
}

/** A click of „Postaw” with „Zastępuj”: what it takes off in the same step, named `step`; the unit of a
 *  seat it stands, null for another kind; the placement, whether it placed; and what follows it, the
 *  words of why it placed nothing where it did not. */
export interface Replacement {
  readonly cleared: ErasedObjects;
  readonly step: CatalogueText;
  readonly unit: NewOwnedUnit | null;
  readonly place: () => boolean;
  readonly placed: () => void;
  readonly failed: () => void;
}

/** „Postaw” on the map: armed, it follows the pointer with the ghost and places on a click. */
export interface PlaceTool {
  arm(): void;
  /** Put the tool down without calling it cancelled, as leaving the stage does. */
  release(): void;
  /** What it places changed: the ghost and the hint follow. */
  refresh(): void;
  /** Alt + click on node `at`, armed or not: take the kind, level and owner of the object there. */
  takeAt(at: Tile, press: MapPress): void;
  dispose(): void;
}

/**
 * „Postaw” placing singly: each press places one object of the chosen kind, level and
 * owner on the node under the pointer as one undo step, shown while the button is held, and the tool
 * stays armed; a spot the placement
 * refuses, off the map too, shows the ghost with a cross and the reason, naming what stands there, which
 * also replaces the left button's hint, and a click there places nothing and says why. Alt + click takes
 * the kind, level and owner of the object drawn front-most under the pointer, and while Alt is held the
 * hint says so. The ghost hides over the object just placed until the pointer leaves its node or the
 * history steps. A person's press places on the release instead: a drag lays a squad in ranks over the
 * rectangle it spans, each body marked and their count at the pointer, as one undo step. So does a
 * palisade's: a drag lays a run from the press to the pointer as the game's wall line routes it, around
 * what stands in the way, Shift keeping it straight; each post shows as a ghost, red with a cross from the
 * first refused one on, and the release lays the posts before it as one undo step. Esc and the right
 * button take a run back.
 */
export function createPlaceTool(deps: PlaceToolDeps): PlaceTool {
  const { words, model, scope, map } = deps;
  const { terrain } = scope;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const lifetime = new AbortController();
  let armed = false;
  let hover: { readonly at: Tile; readonly offMap: boolean } | null = null;
  /** The node of the object just placed, until the pointer leaves it or the history steps. */
  let placedAt: Tile | null = null;
  /** Set while the tool's own placement changes the map. */
  let ownEdit = false;
  let altHeld = false;
  /** Set from a press that placed until its release, which then places nothing more. */
  let placedOnPress = false;
  /** A drag laying people in ranks: the node pressed and the one the pointer is on. */
  let squad: { readonly from: Tile; readonly to: Tile } | null = null;
  const planSquad = squadPlanner(deps.owned, () => scope.script);
  /** A drag laying a run of palisade, and whether Esc took one back before the button came up, so the
   *  release places nothing. */
  let run: Run | null = null;
  let runDropped = false;
  let shiftHeld = false;
  /** The sprite of the kind and level the ghost shows, by `name:level`. */
  let sprite: { readonly key: string; readonly sprite: MapObjectSprite | null } | null = null;
  let wanted = '';
  /** The picture a run's posts show, drawn from the ghost's sprite. */
  let runPicture: { readonly from: MapObjectSprite; readonly picture: SownMark['picture'] } | null = null;
  const takeKey: ToolHint = {
    inputs: [{ key: ALT_KEY }, { joint: '+' }, { mouse: 'left' }],
    does: words.mouse.takes,
  };
  const squadKey: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.squad };
  const runKey: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.run };
  const runKeys: readonly ToolHint[] = [
    { inputs: [{ key: SHIFT_KEY }], does: words.mouse.straight },
    { inputs: [{ mouse: 'right' }, { joint: '/' }, { key: ESC_KEY }], does: words.mouse.cancelsStroke },
  ];
  // While Alt is held the left button's hint says what Alt + click does already; a person's kind says
  // that a drag lays a squad and a palisade's that it lays a run, whose drag says how to keep it straight
  // and how to take it back.
  const tellMouse = (left: string, drag: ToolHint | null = null): void =>
    map.setMouse({
      left,
      right: words.mouse.erasesSame,
      keys:
        run === null
          ? [...(altHeld ? [] : [takeKey]), ...(drag === null ? [] : [drag]), ...deps.keys()]
          : runKeys,
    });
  /** Whether `entry` is a kind the game builds as a line, which a drag lays as a run. */
  const runsAsLine = (entry: CatalogueEntry): entry is LandscapeEntry =>
    entry.thing === 'landscape' && deps.linePosts.has(entry.kind.name);
  /** The hint of what a drag of `entry` lays, null for a kind a drag lays nothing more of. */
  const dragKeyOf = (entry: CatalogueEntry): ToolHint | null =>
    isPerson(entry) ? squadKey : runsAsLine(entry) ? runKey : null;
  /** The landscape object standing on node `at`: its graphic's name, level and owner; null for none. */
  const objectAt = (
    at: Tile,
  ): { readonly name: string; readonly level: number; readonly owner: number } | null => {
    if (at.col < 0 || at.row < 0 || at.col >= nodeWidth || at.row >= nodeHeight) return null;
    const node = at.row * nodeWidth + at.col;
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    if (name === undefined) return null;
    const level = terrain.lanes.objectLevel[node] ?? 0;
    return { name, level, owner: terrain.lanes.objectOwner[node] ?? NO_OWNER };
  };
  const tag = bcp47Tag();
  /** The words of what a placement stands in place of: what `cleared` takes off, and `over`, what it
   *  takes off its own node. */
  const replacedText = (cleared: ErasedObjects, over: Partial<Replaced> = {}): Trial['replaced'] => {
    const none = cleared === NOTHING_CLEARED && over.objects === undefined && over.shoals === undefined;
    if (none) return null;
    return replacedWords(words, tag, replacedOf(scope, cleared, over), {
      kinds: deps.kinds,
      object: deps.labelOf,
      unit: deps.unitLabel,
    });
  };
  /** A trial that places, or refuses with `refusal`, over nothing. */
  const plainTrial = (refusal: string | null, cover: GroundCover = NO_COVER): Trial => ({
    refusal,
    cover,
    cleared: NOTHING_CLEARED,
    replaced: null,
  });

  /** The nodes the units stand on, read again once the script changed. */
  let units: { readonly script: object; readonly nodes: ReadonlySet<number> } | null = null;
  const takenByUnits = (): ReadonlySet<number> => {
    const { script } = scope;
    if (units?.script !== script) units = { script, nodes: unitNodes(terrain, script.units) };
    return units.nodes;
  };
  /** The nodes a herd of `count` placed at `at` takes. */
  const herdAt = (at: Tile, count: number): LatticeNode[] =>
    herdNodes(terrain, takenByUnits(), { hx: at.col, hy: at.row }, count, map.walkable);
  /** The nodes a click of a herd of `count` on `at` puts its animals on as `trial` found it: over what
   *  „Zastępuj” takes off, the first on that very node and the rest round it. */
  const herdPlan = (at: Tile, count: number, trial: Trial): LatticeNode[] => {
    if (trial.cleared === NOTHING_CLEARED) return herdAt(at, count);
    const node = { hx: at.col, hy: at.row };
    const taken = new Set([...takenByUnits(), at.row * nodeWidth + at.col]);
    return [node, ...herdNodes(terrain, taken, node, count - 1, map.walkable)];
  };
  /** Why a herd or a shoal is not placed, in words. */
  const unitRefusal = (refusal: HerdRefusal | ShoalRefusal): string => {
    const { refusals } = words;
    switch (refusal) {
      case 'taken':
        return formatMessage(refusals.takenBy, { thing: words.shoal });
      case 'waterOnly':
        return refusals.fishOnWater;
      case 'water':
        return refusals.animalsOnLand;
      case 'shoalsFull':
        return formatMessage(refusals.shoalsFull, { most: MAX_FISH_SWARMS });
      case 'unitsFull':
        return formatMessage(refusals.unitsFull, { most: MAX_LONG_LIST_ENTRIES });
      default:
        return refusals[refusal];
    }
  };
  /** The last trial of an owned unit, which a pointer resting on its node and the click there share. */
  let tried: OwnedTried | null = null;
  /** The owned unit `placing` names tried on `at`, as the map stands; with „Zastępuj” on, over what it
   *  takes off. */
  const ownedTrial = (at: Tile, entry: OwnedEntry, placing: Placing): OwnedTried => {
    const { script } = scope;
    const { owner, kit } = placing;
    const replace = deps.replaces();
    const same =
      tried?.script === script &&
      tried.entry === entry &&
      tried.owner === owner &&
      tried.kit === kit &&
      tried.replace === replace &&
      tried.at.col === at.col &&
      tried.at.row === at.row;
    if (same && tried !== null) return tried;
    const made = deps.owned.unitOf(entry, owner);
    const unit =
      'refusal' in made || made.kind !== 'person' || kit === undefined ? made : { ...made, ...kit };
    const node = { hx: at.col, hy: at.row };
    const base = { script, entry, owner, kit, at, replace, cleared: NOTHING_CLEARED };
    if ('refusal' in unit) {
      tried = { ...base, refusal: unit.refusal, unit: null, shown: null };
      return tried;
    }
    const shown = { ...unit, id: PREVIEW_UNIT_ID, ...node };
    const refusal = deps.owned.refusalAt(unit, node);
    const clearing = refusal !== null && replace ? deps.owned.clearing(unit, node) : null;
    tried =
      clearing === null || clearing.refusal !== null
        ? { ...base, refusal: clearing?.refusal ?? refusal, unit, shown }
        : { ...base, refusal: null, cleared: clearing.cleared, unit, shown };
    return tried;
  };
  /** What a click of `placing` on `at` does: why it places nothing, naming what stands there, or what it
   *  places over and takes off with „Zastępuj”. */
  const trialAt = (at: Tile, placing: Placing): Trial => {
    const { entry } = placing;
    if (placing.refusal !== null) return plainTrial(placing.refusal);
    switch (entry.thing) {
      case 'owned': {
        const { refusal, cleared } = ownedTrial(at, entry, placing);
        return {
          refusal,
          cover: NO_COVER,
          cleared,
          replaced: refusal === null ? replacedText(cleared) : null,
        };
      }
      case 'shoal': {
        const over = deps.replaces();
        const shoal = { hx: at.col, hy: at.row, count: placing.level };
        const refusal = shoalRefusal(terrain, deps.grounds, shoal, over);
        if (refusal !== null) return plainTrial(unitRefusal(refusal));
        const held = over && terrain.fish.some(({ hx, hy }) => hx === at.col && hy === at.row);
        return { ...plainTrial(null), replaced: held ? replacedText(NOTHING_CLEARED, { shoals: 1 }) : null };
      }
      case 'herd':
        return herdTrial(at, placing);
      case 'landscape':
        return landscapeTrial(at, placing, entry);
    }
  };
  /** A herd's trial: round the node clicked, or with „Zastępuj” on a node no animal walks, on that very
   *  node over what takes it, where its ground lets one stand. */
  const herdTrial = (at: Tile, placing: Placing): Trial => {
    const node = { hx: at.col, hy: at.row };
    const refusal = herdRefusal(terrain, deps.grounds, node, placing.level, map.walkable);
    if (refusal === null)
      return plainTrial(herdAt(at, placing.level).length === 0 ? unitRefusal('noRoom') : null);
    const thing = refusal === 'noWay' && deps.replaces() ? deps.thingOn(at.col, at.row) : null;
    const unit = thing?.kind === 'unit' ? scope.script.units.find((each) => each.id === thing.id) : undefined;
    const hidden = thing?.kind === 'unit' && (unit === undefined || !shownUnits(scope.script)(unit));
    if (thing === null || hidden || !groundWalks(map.world(), at.col, at.row))
      return plainTrial(unitRefusal(refusal));
    const cleared = withThing(NOTHING_CLEARED, thing);
    return { refusal: null, cover: NO_COVER, cleared, replaced: replacedText(cleared) };
  };
  /** A landscape object's trial: on its node, over the very object it would be or a post's ground
   *  cover; with „Zastępuj” on over whatever object stands there, taking off the people, animals and
   *  vehicles standing there and the building whose walls do. The road and a closed player's unit keep
   *  their node. */
  const landscapeTrial = (at: Tile, placing: Placing, entry: LandscapeEntry): Trial => {
    const held = objectAt(at);
    const same =
      held !== null &&
      held.name === entry.kind.name &&
      held.level === placing.level &&
      held.owner === (placing.owner ?? NO_OWNER);
    const replace = deps.replaces() && !same;
    const cover = replace ? EVERY_OBJECT : runsAsLine(entry) ? deps.wallCover : NO_COVER;
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    const refusal = landscapeRefusal(terrain, deps.grounds, entry.kind, place, cover);
    if (refusal !== null || !replace) return plainTrial(landscapeText(at, refusal), cover);
    const node = at.row * nodeWidth + at.col;
    if (terrain.lanes.roads[node] === IN_SET) return plainTrial(words.refusals.roadHere);
    const standing = takenByUnits().has(node) ? unitsOnNode(scope, at.col, at.row) : NO_UNITS;
    if (standing.hidden) return plainTrial(words.refusals.unitHere);
    let cleared = NOTHING_CLEARED;
    for (const id of standing.shown) cleared = withThing(cleared, { kind: 'unit', id });
    const building = map.buildingAt(at.col, at.row);
    if (building !== null) {
      const thing = deps.thingOn(at.col, at.row);
      if (thing?.kind !== 'unit')
        return plainTrial(formatMessage(words.refusals.takenBy, { thing: building }));
      cleared = withThing(cleared, thing);
    }
    const over = held === null ? {} : { objects: [held.name] };
    return { refusal: null, cover, cleared, replaced: replacedText(cleared, over) };
  };
  /** The words of a landscape object's `refusal` on node `at`, naming what stands there, and where the
   *  node takes the object, what of a building, a unit or the road holds it; null where it places. */
  const landscapeText = (at: Tile, refusal: LandscapeRefusal | null): string | null => {
    if (refusal === 'taken') {
      const name = terrain.names.objects[terrain.lanes.objectType[at.row * nodeWidth + at.col] ?? NO_OBJECT];
      return name === undefined
        ? words.refusals.taken
        : formatMessage(words.refusals.takenBy, { thing: deps.labelOf(name) });
    }
    if (refusal !== null) return words.refusals[refusal];
    // The refusal has read the object on the node already: what stands there now is cover it takes off.
    switch (deps.free.takerAt(at.col, at.row, true)) {
      case 'building':
        return formatMessage(words.refusals.takenBy, { thing: map.buildingAt(at.col, at.row) ?? '' });
      case 'unit':
        return words.refusals.unitHere;
      case 'road':
        return words.refusals.roadHere;
      default:
        return null;
    }
  };
  /** What the game tells a player of the node a held signpost is over, put into words under the ghost;
   *  null where it says nothing. */
  const signpostNote = (
    placing: Placing,
    at: Tile | null,
  ): { readonly text: string; readonly warns: boolean } | null => {
    const seat = placing.owner;
    const held = isSignpost(placing.entry) && seat !== null ? { seat, at } : null;
    const spot = map.signposts.hold(held);
    if (spot?.fits !== false) return null;
    return spot.near === null
      ? { text: words.signpostNoErect, warns: false }
      : {
          text: formatMessage(words.signpostTooClose, { near: spot.near, spacing: SIGNPOST_SPACING_NODES }),
          warns: true,
        };
  };
  const draw = (): void => {
    if (!armed) return;
    const placing = deps.placing(hover?.at ?? null);
    const { entry } = placing;
    const posted = signpostNote(placing, hover === null || hover.offMap ? null : hover.at);
    const key = entry.thing === 'landscape' ? `${entry.kind.name}:${placing.level}` : '';
    if (key !== wanted) {
      wanted = key;
      if (entry.thing === 'landscape')
        void deps.sprite(entry.kind.name, placing.level).then((drawn) => {
          if (wanted !== key) return;
          sprite = { key, sprite: drawn };
          draw();
        });
    }
    const placesText = formatMessage(words.mouse.places, { kind: placing.entry.label });
    const dragKey = dragKeyOf(entry);
    if (run !== null) {
      drawRun(run);
      return;
    }
    if (squad !== null && entry.thing === 'owned') {
      drawSquad(squad, entry, placing);
      return;
    }
    if (hover === null) {
      tellMouse(altHeld ? words.mouse.takes : placesText, dragKey);
      map.ghost(null);
      map.units.hover(null, false);
      return;
    }
    const { at, offMap } = hover;
    const trial = offMap ? plainTrial(words.refusals.outsideMap) : trialAt(at, placing);
    const reason = trial.refusal;
    const refusedText = reason === null ? null : formatMessage(words.mouse.refused, { reason });
    const { replaced } = trial;
    const placesHere =
      replaced === null
        ? placesText
        : formatMessage(words.mouse.placesOver, { kind: placing.entry.label, thing: replaced.text });
    tellMouse(altHeld ? words.mouse.takes : (refusedText ?? placesHere), dragKey);
    const overPlaced = placedAt !== null && at.col === placedAt.col && at.row === placedAt.row;
    if (overPlaced || altHeld || offMap) map.units.hover(null, false);
    if (overPlaced || altHeld) {
      map.ghost(null);
      return;
    }
    // A building shows as the game's own ghost of it, on the ground it would take.
    const shown = entry.thing === 'owned' && !offMap ? ownedTrial(at, entry, placing).shown : null;
    map.units.hover(shown?.kind === 'building' ? [shown] : null, reason !== null);
    // A herd shows each node an animal takes, and how many of the herd fit where fewer do.
    const herd = entry.thing === 'herd' && reason === null ? herdPlan(at, placing.level, trial) : [];
    map.ghost({
      sprite: sprite?.key === key ? sprite.sprite : null,
      hx: at.col,
      hy: at.row,
      others: herd.slice(1),
      ring: placing.owner === null ? null : map.ownerColour(placing.owner),
      amount:
        herd.length > 0 && herd.length < placing.level
          ? {
              text: formatMessage(words.herdFits, { placed: herd.length, asked: placing.level }),
              tint: PLAIN_TINT,
            }
          : deps.amount(placing),
      refusal: reason,
      note:
        replaced === null ? (posted?.text ?? null) : formatMessage(words.replaces, { thing: replaced.text }),
      warns: replaced === null ? posted?.warns === true : replaced.warns,
    });
  };
  /** The people a drag from `laid.from` to `laid.to` lays, or why none: the person `placing` names, and
   *  the nodes the planner lets him stand on. */
  const squadOf = (laid: NonNullable<typeof squad>, entry: OwnedEntry, placing: Placing) => {
    const { unit, refusal } = ownedTrial(laid.from, entry, placing);
    if (unit?.kind !== 'person') return { person: null, cells: [], refusal: refusal ?? words.refusals.taken };
    const plan = planSquad(unit, nodeOf(laid.from), nodeOf(laid.to));
    return { person: unit, ...plan };
  };
  /** The drag's people as marks on their nodes in the owner's colour, and at the pointer how many of
   *  which kind it lays, or why none. */
  const drawSquad = (laid: NonNullable<typeof squad>, entry: OwnedEntry, placing: Placing): void => {
    const { person, cells, refusal } = squadOf(laid, entry, placing);
    const text = formatMessage(words.squad, { count: cells.length, kind: entry.label });
    tellMouse(
      refusal === null
        ? formatMessage(words.mouse.places, { kind: text })
        : formatMessage(words.mouse.refused, { reason: refusal }),
      squadKey,
    );
    map.units.hover(
      person === null || refusal !== null
        ? null
        : cells.map((at) => ({ ...person, id: PREVIEW_UNIT_ID, ...at })),
      false,
    );
    map.ghost({
      sprite: null,
      hx: laid.to.col,
      hy: laid.to.row,
      others: [],
      ring: placing.owner === null ? null : map.ownerColour(placing.owner),
      amount: null,
      refusal,
      note: refusal === null ? text : null,
    });
  };
  /** Lay the people of a drag as one undo step, a drag that stayed on its node placing one as a click. */
  const lay = (laid: NonNullable<typeof squad>): void => {
    if (laid.from.col === laid.to.col && laid.from.row === laid.to.row) {
      place(laid.from);
      return;
    }
    const placing = deps.placing(laid.from);
    const { entry } = placing;
    if (entry.thing !== 'owned') return;
    const { person, cells, refusal } = squadOf(laid, entry, placing);
    if (person === null || refusal !== null) {
      refused(refusal ?? words.refusals.taken);
      draw();
      return;
    }
    const laidDown = placePeople(scope.script, person, cells);
    if ('refused' in laidDown) {
      refused(deps.owned.refusalText(laidDown, false));
      draw();
      return;
    }
    ownEdit = true;
    try {
      commitDocumentEdit(model, deps.history, {
        stage: 'objects',
        subMap: scope.subMap,
        step: { key: 'objects.steps.squad', params: { kind: entry.label, count: cells.length } },
        swaps: [
          {
            document: 'script',
            subMap: scope.subMap,
            base: scope.script,
            next: laidDown.script,
            parts: ['units'],
          },
        ],
      });
    } finally {
      ownEdit = false;
    }
    map.units.hold(laidDown.placed);
    placedAt = laid.to;
    draw();
  };
  /** Whether node `at` holds a post of a line kind owned as `owner` is, which a run passes without
   *  laying another, as the game's wall line passes its own walls. */
  const postAt = (at: LineNode, owner: number | null): boolean => {
    if (at.col < 0 || at.row < 0 || at.col >= nodeWidth || at.row >= nodeHeight) return false;
    const node = at.row * nodeWidth + at.col;
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    const stands = terrain.lanes.objectOwner[node] ?? NO_OWNER;
    return name !== undefined && deps.linePosts.has(name) && (stands === NO_OWNER ? null : stands) === owner;
  };
  /** Start a run of `placing` pressed at `at`; false where the node refuses a post, which a press there
   *  answers as a click. */
  const startRun = (at: Tile, placing: Placing): boolean => {
    const { entry, level, owner } = placing;
    if (!runsAsLine(entry)) return false;
    const runPlacing = { ...placing, entry };
    // The run reaches no farther than its steps from the press, so the ground round it is read once.
    const reach = {
      minHx: at.col - RUN_MOST_STEPS,
      maxHx: at.col + RUN_MOST_STEPS,
      minHy: at.row - RUN_MOST_STEPS,
      maxHy: at.row + RUN_MOST_STEPS,
    };
    const refusals = landscapeRefusals(
      terrain,
      deps.grounds,
      entry.kind,
      reach,
      level,
      owner,
      deps.wallCover,
    );
    const refusal = (node: LineNode): string | null =>
      placing.refusal ?? landscapeText(node, refusals(node.col, node.row));
    const line = createLineTool({
      tool: 'run',
      maxEdges: RUN_MOST_STEPS,
      canPlace: (node) => refusal(node) === null,
      built: (node) => postAt(node, owner),
      answersKey: () => String(model.generation),
      commit: (nodes) => layRun(runPlacing, nodes),
    });
    line.click(at);
    if (line.anchor() === null) return false;
    run = { placing: runPlacing, line, refusal, to: at };
    return true;
  };
  /** Why the run's first refused node takes no post, null for a run without one. */
  const runRefusal = (laid: Run, path: readonly LinePreviewNode[]): string | null => {
    const first = path.find((node) => node.state === 'blocked');
    return first === undefined ? null : (laid.refusal(first) ?? words.refusals.taken);
  };
  /** The picture of a run's posts: the ghost's sprite on a texture of its own, drawn once per sprite. */
  const postPicture = (): SownMark['picture'] => {
    const drawn = sprite?.key === wanted ? sprite.sprite : null;
    if (drawn === null) return null;
    if (runPicture?.from !== drawn) {
      runPicture?.picture?.texture.destroy(true);
      const texture = textureOf(drawn);
      const frame = drawn.frames[0];
      runPicture = {
        from: drawn,
        picture:
          texture === null || frame === undefined
            ? null
            : {
                texture,
                offsetX: frame.offsetX * drawn.scale,
                offsetY: frame.offsetY * drawn.scale,
                scale: drawn.scale,
              },
      };
    }
    return runPicture.picture;
  };
  /** The run as it would be laid: a ghost on each node a post goes on, red with a cross on the refused
   *  ones, and at its end how many posts it lays and why the red ones take none. */
  const drawRun = (laid: Run): void => {
    const path = laid.line.preview(laid.to, shiftHeld);
    const picture = postPicture();
    map.marks.sowing(
      path.flatMap((node): SownMark[] =>
        node.state === 'built'
          ? []
          : [{ hx: node.col, hy: node.row, picture, tint: PLAIN_TINT, refused: node.state === 'blocked' }],
      ),
    );
    const posts = path.filter((node) => node.state === 'open').length;
    // The words stand at the run's end, where a straight or capped run stops short of the pointer.
    const end = path.at(-1) ?? laid.to;
    // A run over the owner's own posts alone lays none, as a click on one would.
    const reason = runRefusal(laid, path) ?? (posts === 0 ? laid.refusal(end) : null);
    const text = formatMessage(words.run, { count: posts, kind: laid.placing.entry.label });
    tellMouse(
      posts === 0
        ? formatMessage(words.mouse.refused, { reason: reason ?? words.refusals.taken })
        : formatMessage(words.mouse.places, { kind: text }),
    );
    map.ghost({
      sprite: null,
      hx: end.col,
      hy: end.row,
      others: [],
      ring: laid.placing.owner === null ? null : map.ownerColour(laid.placing.owner),
      amount: null,
      refusal: reason,
      note: reason === null ? text : null,
    });
  };
  /** Lay the posts of `nodes` as one undo step, a lone post as a placing of its kind. */
  const layRun = (placing: Run['placing'], nodes: readonly LineNode[]): void => {
    const { entry, level, owner } = placing;
    const places = nodes.map(({ col, row }) => ({ hx: col, hy: row, level, owner }));
    const name =
      places.length === 1
        ? { key: 'objects.steps.place', params: { kind: entry.label } }
        : { key: 'objects.steps.run', params: { kind: entry.label, count: places.length } };
    ownEdit = true;
    let refusal: ReturnType<typeof placeLandscapeObjects> = null;
    try {
      const step = { name, stage: 'objects' } as const;
      refusal = placeLandscapeObjects(
        model,
        deps.history,
        scope.subMap,
        deps.grounds,
        entry.kind,
        places,
        step,
        deps.wallCover,
      );
    } finally {
      ownEdit = false;
    }
    if (refusal !== null) refused(words.refusals[refusal]);
  };
  /** The release lays the run: the posts up to its first refused node, as one undo step, saying what of it
   *  stays unlaid and why; a run that lays nothing says why, as a click there would. */
  const endRun = (laid: Run): void => {
    const from = laid.line.anchor() ?? laid.to;
    const path = laid.line.preview(laid.to, shiftHeld);
    const reason = runRefusal(laid, path);
    const asked = path.filter((node) => node.state !== 'built').length;
    const placed = path.filter((node) => node.state === 'open').length;
    if (laid.line.click(laid.to, { straight: shiftHeld })) {
      placedAt = laid.to;
      if (reason !== null) deps.toast(formatMessage(words.runPartial, { placed, asked, reason }));
    } else refused(reason ?? laid.refusal(from) ?? words.refusals.taken);
  };
  /** Take the run back: its ghosts go and nothing is laid. */
  const dropRun = (): void => {
    if (run === null) return;
    run = null;
    map.marks.sowing(null);
  };
  /** Place what `placing` names at `at` as `found` found it; why it placed nothing in words, null where it
   *  placed. */
  const placeAt = (at: Tile, placing: Placing, found: Trial): string | null => {
    const { entry, level } = placing;
    const node = { hx: at.col, hy: at.row };
    if (entry.thing === 'owned') {
      const { unit } = ownedTrial(at, entry, placing);
      const trial = unit === null ? null : deps.owned.place(unit, node, found.cleared);
      if (trial === null) return words.refusals.taken;
      if ('refusal' in trial) return trial.refusal;
      commitDocumentEdit(model, deps.history, {
        stage: 'objects',
        subMap: scope.subMap,
        step: { key: 'objects.steps.place', params: { kind: entry.label } },
        swaps: [
          {
            document: 'script',
            subMap: scope.subMap,
            base: scope.script,
            next: trial.script,
            parts: ['units'],
          },
        ],
      });
      map.units.hold(trial.placed);
      return null;
    }
    if (entry.thing === 'shoal') {
      const name = { key: 'objects.steps.shoal', params: { count: level } };
      const step = { name, stage: 'objects' } as const;
      const shoal = { ...node, count: level };
      const refusal = placeShoal(
        model,
        deps.history,
        scope.subMap,
        deps.grounds,
        shoal,
        step,
        deps.replaces(),
      );
      return refusal === null ? null : unitRefusal(refusal);
    }
    if (entry.thing === 'herd') {
      const nodes = herdPlan(at, level, found);
      // One animal is a placing like any other kind's.
      const name =
        nodes.length === 1
          ? { key: 'objects.steps.place', params: { kind: entry.label } }
          : { key: 'objects.steps.herd', params: { kind: entry.label, count: nodes.length } };
      const before = scope.script.units.length;
      const refusal = placeAnimals(
        model,
        deps.history,
        scope.subMap,
        nodes.map((node) => ({ ...node, species: entry.species, seat: placing.owner ?? undefined })),
        { name, stage: 'objects' },
      );
      if (refusal !== null) return unitRefusal(refusal);
      // A species the world shown has no animal of shows as marks until the world built next has it.
      map.units.hold(scope.script.units.slice(before));
      if (nodes.length < level)
        deps.toast(formatMessage(words.herdPartial, { placed: nodes.length, asked: level }));
      return null;
    }
    const step = {
      name: { key: 'objects.steps.place', params: { kind: entry.label } },
      stage: 'objects',
    } as const;
    const place = { ...node, level, owner: placing.owner };
    const refusal = placeLandscapeObject(
      model,
      deps.history,
      scope.subMap,
      deps.grounds,
      entry.kind,
      place,
      step,
      found.cover,
    );
    return refusal === null ? null : landscapeText(at, refusal);
  };
  const place = (at: Tile): void => {
    const placing = deps.placing(at);
    const trial = trialAt(at, placing);
    if (trial.refusal !== null) {
      refused(trial.refusal);
      return;
    }
    /** Why the placement placed nothing, once it ran. */
    let missed: string | null = null;
    const run = (): boolean => {
      ownEdit = true;
      try {
        missed = placeAt(at, placing, trial);
        return missed === null;
      } finally {
        ownEdit = false;
      }
    };
    const placed = (): void => {
      placedAt = at;
      draw();
    };
    const failed = (): void => refused(missed ?? words.refusals.taken);
    const { replaced, cleared } = trial;
    if (replaced === null) {
      if (run()) placed();
      else failed();
      return;
    }
    const { entry } = placing;
    const unit = entry.thing === 'owned' ? ownedTrial(at, entry, placing).unit : null;
    const step = { key: 'objects.steps.replace', params: { kind: entry.label, old: replaced.text } };
    deps.replace({ cleared, step, unit, place: run, placed, failed });
  };
  /** A click that placed nothing says why, as the ghost said before it. */
  const refused = (reason: string): void => deps.toast(formatMessage(words.scatter.nothing, { reason }));
  /** Take the landscape object drawn under the press, else the one on its node, else the node's shoal,
   *  else an animal standing there. */
  const take = (at: Tile, press: MapPress): void => {
    const drawn = map.objectAt(press.clientX, press.clientY) ?? at;
    const node = drawn.row * nodeWidth + drawn.col;
    const type = terrain.lanes.objectType[node] ?? NO_OBJECT;
    const name = terrain.names.objects[type];
    if (type !== NO_OBJECT && name !== undefined) {
      const owner = terrain.lanes.objectOwner[node] ?? NO_OWNER;
      const level = terrain.lanes.objectLevel[node] ?? 0;
      deps.took({ thing: 'landscape', name, level, owner: owner === NO_OWNER ? null : owner });
      return;
    }
    const shoal = terrain.fish.find(({ hx, hy }) => hx === at.col && hy === at.row);
    if (shoal !== undefined) {
      deps.took({ thing: 'shoal', count: shoal.count });
      return;
    }
    const animal = scope.script.units.find(
      (unit) => unit.kind === 'animal' && unit.hx === at.col && unit.hy === at.row,
    );
    if (animal?.kind === 'animal') {
      deps.took({
        thing: 'herd',
        species: animal.species,
        owner: animal.seat === 'wild' ? null : animal.seat,
      });
      return;
    }
    const owned = deps.ownedAt(at.col, at.row);
    if (owned !== null) deps.took({ thing: 'owned', ...owned });
    else deps.toast(words.nothingToPick);
  };
  // An undo or redo changes what stands where, and ends the hiding over the object just placed.
  const stop = model.listen((change) => {
    const objects = change.kind === 'nodes' && change.lane === 'objectType';
    const units = change.kind === 'document' && change.document === 'script';
    if (change.subMap !== scope.subMap || !(objects || units || change.kind === 'fish')) return;
    if (!ownEdit) placedAt = null;
    draw();
  });
  // The game's verdict on a held signpost's node lands after the pointer reached it.
  const stopSpots = map.signposts.listen(draw);
  const holdAlt = (held: boolean): void => {
    if (altHeld === held) return;
    altHeld = held;
    draw();
  };
  /** A held Shift keeps a run to the nearest straight line, as the game's wall line does. */
  const holdShift = (held: boolean): void => {
    if (shiftHeld === held) return;
    shiftHeld = held;
    if (run !== null) draw();
  };
  const options = { signal: lifetime.signal };
  window.addEventListener('keydown', (event) => event.key === 'Alt' && holdAlt(true), options);
  window.addEventListener('keyup', (event) => event.key === 'Alt' && holdAlt(false), options);
  window.addEventListener('keydown', (event) => event.key === SHIFT_KEY && holdShift(true), options);
  window.addEventListener('keyup', (event) => event.key === SHIFT_KEY && holdShift(false), options);
  window.addEventListener(
    'blur',
    () => {
      holdAlt(false);
      holdShift(false);
    },
    options,
  );
  // Esc takes a run back and keeps the tool, before the shell hears it and puts the tool down; in the
  // capture phase, as the brush's stroke hears it.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== ESCAPE_KEY || run === null || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isFieldKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      dropRun();
      runDropped = true;
      draw();
    },
    { ...options, capture: true },
  );

  return {
    arm() {
      // Armed already: arming again would cancel the tool's own pick and put it down.
      if (armed) {
        draw();
        return;
      }
      armed = true;
      placedAt = null;
      map.arm({
        drag: null,
        stays: true,
        continuous: true,
        tool: true,
        // The press places, so what it places shows while the button is still held.
        dragging(at) {
          placedOnPress = false;
          runDropped = false;
          if (altHeld || hover?.offMap === true) return;
          const placing = deps.placing(at);
          // A person's press starts a squad, and a palisade's a run, which the release lays.
          if (isPerson(placing.entry)) {
            squad = { from: at, to: at };
            draw();
            return;
          }
          if (startRun(at, placing)) {
            draw();
            return;
          }
          place(at);
          placedOnPress = true;
        },
        dropped() {
          squad = null;
          dropRun();
          draw();
        },
        hovering(at, offMap) {
          if (at?.col !== placedAt?.col || at?.row !== placedAt?.row) placedAt = null;
          hover = at === null ? null : { at, offMap };
          if (squad !== null && at !== null && !offMap) squad = { from: squad.from, to: at };
          if (run !== null && at !== null) run.to = at;
          draw();
        },
        picked(at, _size, press) {
          const pressPlaced = placedOnPress;
          placedOnPress = false;
          const laid = squad;
          squad = null;
          if (laid !== null && !press.alt) {
            lay(laid);
            return;
          }
          const drawn = run;
          dropRun();
          if (drawn !== null) {
            endRun(drawn);
            draw();
            return;
          }
          if (runDropped) {
            runDropped = false;
            return;
          }
          if (pressPlaced) return;
          if (press.alt) take(at, press);
          else if (hover?.offMap === true) refused(words.refusals.outsideMap);
          else place(at);
        },
        cancelled() {
          armed = false;
          squad = null;
          dropRun();
          hover = null;
          map.signposts.hold(null);
          map.ghost(null);
          map.units.hover(null, false);
          map.setMouse(null);
          deps.putDown();
        },
      });
      draw();
    },
    release() {
      if (!armed) return;
      armed = false;
      squad = null;
      dropRun();
      hover = null;
      map.signposts.hold(null);
      map.ghost(null);
      map.units.hover(null, false);
      map.setMouse(null);
      map.release();
    },
    refresh: draw,
    takeAt: (at, press) => take(at, press),
    dispose() {
      armed = false;
      lifetime.abort();
      stop();
      stopSpots();
      map.signposts.hold(null);
      dropRun();
      runPicture?.picture?.texture.destroy(true);
      map.ghost(null);
    },
  };
}
