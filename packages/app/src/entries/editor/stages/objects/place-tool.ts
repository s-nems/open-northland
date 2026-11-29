import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  type GroundTable,
  MAX_FISH_SWARMS,
  MAX_LONG_LIST_ENTRIES,
  type PersonEquipment,
} from '@open-northland/data/map-format';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  type FreeNodes,
  type HerdRefusal,
  herdNodes,
  herdRefusal,
  type LatticeNode,
  landscapeRefusal,
  type NewOwnedUnit,
  placeAnimals,
  placeLandscapeObject,
  placePeople,
  placeShoal,
  type ShoalRefusal,
  shoalRefusal,
  unitNodes,
} from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { MapPress } from '../../shell/armed.js';
import type { ToolHint } from '../../shell/mouse-line.js';
import { PREVIEW_UNIT_ID } from '../../view/unit-preview.js';
import { PLAIN_TINT } from './amounts.js';
import type { CatalogueEntry, OwnedEntry } from './catalogue.js';
import type { GhostView } from './ghost.js';
import type { ObjectsMap } from './map.js';
import type { OwnedPlacing } from './owned/placing.js';
import { squadPlanner } from './owned/squad.js';

/** What Alt + click took off a node: a landscape object with its level and owner, a shoal with its fish,
 *  or an animal's species. */
export type Taken =
  | {
      readonly thing: 'landscape';
      readonly name: string;
      readonly level: number;
      readonly owner: number | null;
    }
  | { readonly thing: 'shoal'; readonly count: number }
  | { readonly thing: 'herd'; readonly species: string }
  | {
      readonly thing: 'owned';
      readonly kind: OwnedEntry['kind'];
      readonly slug: string;
      readonly tribe: string;
      readonly owner: number | null;
      /** A person's goods, which people placed of his kind take. */
      readonly equipment?: PersonEquipment | undefined;
    };

/** What one click of „Postaw” places on a node: the kind, its level and its owner, a person's goods, and
 *  why what the author chose takes nothing there before the node's own rules ask, null where it takes
 *  this kind. */
export interface Placing {
  readonly entry: CatalogueEntry;
  readonly level: number;
  readonly owner: number | null;
  readonly equipment?: PersonEquipment | undefined;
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
const nodeOf = (at: Tile): LatticeNode => ({ hx: at.col, hy: at.row });

/** The key the mouse line names for taking a kind, as the keyboard prints it. */
const ALT_KEY = 'Alt';

type Unit = MapModel['main']['script']['units'][number];

/** A trial of an owned unit on a node for the chosen kind and owner: why it would not stand there, null
 *  where it would, and the unit a click places, shown before it is placed. */
interface OwnedTried {
  readonly script: object;
  readonly entry: OwnedEntry;
  readonly owner: number | null;
  readonly equipment: PersonEquipment | undefined;
  readonly at: Tile;
  readonly refusal: string | null;
  readonly unit: NewOwnedUnit | null;
  readonly shown: Unit | null;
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
 * rectangle it spans, each body marked and their count at the pointer, as one undo step.
 */
export function createPlaceTool(deps: PlaceToolDeps): PlaceTool {
  const { words, model, scope, map } = deps;
  const { terrain } = scope;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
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
  /** The sprite of the kind and level the ghost shows, by `name:level`. */
  let sprite: { readonly key: string; readonly sprite: MapObjectSprite | null } | null = null;
  let wanted = '';
  const takeKey: ToolHint = {
    inputs: [{ key: ALT_KEY }, { joint: '+' }, { mouse: 'left' }],
    does: words.mouse.takes,
  };
  const squadKey: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.squad };
  // While Alt is held the left button's hint says what Alt + click does already; a person's kind says
  // that a drag lays a squad.
  const tellMouse = (left: string, person = false): void =>
    map.setMouse({
      left,
      right: words.mouse.erasesSame,
      keys: [...(altHeld ? [] : [takeKey]), ...(person ? [squadKey] : []), ...deps.keys()],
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
  /** The owned unit `placing` names tried on `at`, as the map stands. */
  const ownedTrial = (at: Tile, entry: OwnedEntry, placing: Placing): OwnedTried => {
    const { script } = scope;
    const { owner, equipment } = placing;
    const same =
      tried?.script === script &&
      tried.entry === entry &&
      tried.owner === owner &&
      tried.equipment === equipment &&
      tried.at.col === at.col &&
      tried.at.row === at.row;
    if (same && tried !== null) return tried;
    const made = deps.owned.unitOf(entry, owner);
    const unit =
      'refusal' in made || made.kind !== 'person' || equipment === undefined ? made : { ...made, equipment };
    const node = { hx: at.col, hy: at.row };
    tried =
      'refusal' in unit
        ? { script, entry, owner, equipment, at, refusal: unit.refusal, unit: null, shown: null }
        : {
            script,
            entry,
            owner,
            equipment,
            at,
            refusal: deps.owned.refusalAt(unit, node),
            unit,
            shown: { ...unit, id: PREVIEW_UNIT_ID, ...node },
          };
    return tried;
  };
  /** Why a click on `at` places nothing, naming what stands there; null where it places. */
  const refusalAt = (at: Tile, placing: Placing): string | null => {
    const { entry } = placing;
    if (placing.refusal !== null) return placing.refusal;
    if (entry.thing === 'owned') {
      return ownedTrial(at, entry, placing).refusal;
    }
    if (entry.thing === 'shoal') {
      const refusal = shoalRefusal(terrain, deps.grounds, { hx: at.col, hy: at.row, count: placing.level });
      return refusal === null ? null : unitRefusal(refusal);
    }
    if (entry.thing === 'herd') {
      const refusal = herdRefusal(
        terrain,
        deps.grounds,
        { hx: at.col, hy: at.row },
        placing.level,
        map.walkable,
      );
      if (refusal !== null) return unitRefusal(refusal);
      return herdAt(at, placing.level).length === 0 ? unitRefusal('noRoom') : null;
    }
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    const refusal = landscapeRefusal(terrain, deps.grounds, entry.kind, place);
    if (refusal === 'taken') {
      const name = terrain.names.objects[terrain.lanes.objectType[at.row * nodeWidth + at.col] ?? NO_OBJECT];
      return name === undefined
        ? words.refusals.taken
        : formatMessage(words.refusals.takenBy, { thing: deps.labelOf(name) });
    }
    if (refusal !== null) return words.refusals[refusal];
    switch (deps.free.takerAt(at.col, at.row)) {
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
  const draw = (): void => {
    if (!armed) return;
    const placing = deps.placing(hover?.at ?? null);
    const { entry } = placing;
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
    const person = isPerson(entry);
    if (squad !== null && entry.thing === 'owned') {
      drawSquad(squad, entry, placing);
      return;
    }
    if (hover === null) {
      tellMouse(altHeld ? words.mouse.takes : placesText, person);
      map.ghost(null);
      map.units.hover(null, false);
      return;
    }
    const { at, offMap } = hover;
    const reason = offMap ? words.refusals.outsideMap : refusalAt(at, placing);
    const refusedText = reason === null ? null : formatMessage(words.mouse.refused, { reason });
    tellMouse(altHeld ? words.mouse.takes : (refusedText ?? placesText), person);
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
    const herd = entry.thing === 'herd' && reason === null ? herdAt(at, placing.level) : [];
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
      note: null,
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
      true,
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
  /** Place what `placing` names at `at`; whether it placed anything. */
  const placeAt = (at: Tile, placing: Placing): boolean => {
    const { entry, level } = placing;
    const node = { hx: at.col, hy: at.row };
    if (entry.thing === 'owned') {
      const { unit } = ownedTrial(at, entry, placing);
      const trial = unit === null ? null : deps.owned.place(unit, node);
      if (trial === null || 'refusal' in trial) return false;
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
      return true;
    }
    if (entry.thing === 'shoal') {
      const name = { key: 'objects.steps.shoal', params: { count: level } };
      const step = { name, stage: 'objects' } as const;
      return (
        placeShoal(model, deps.history, scope.subMap, deps.grounds, { ...node, count: level }, step) === null
      );
    }
    if (entry.thing === 'herd') {
      const nodes = herdAt(at, level);
      // One animal is a placing like any other kind's.
      const name =
        nodes.length === 1
          ? { key: 'objects.steps.place', params: { kind: entry.label } }
          : { key: 'objects.steps.herd', params: { kind: entry.label, count: nodes.length } };
      const before = scope.script.units.length;
      const placed =
        placeAnimals(
          model,
          deps.history,
          null,
          nodes.map((node) => ({ ...node, species: entry.species })),
          { name, stage: 'objects' },
        ) === null;
      // A species the world shown has no animal of shows as marks until the world built next has it.
      if (placed) map.units.hold(scope.script.units.slice(before));
      if (placed && nodes.length < level)
        deps.toast(formatMessage(words.herdPartial, { placed: nodes.length, asked: level }));
      return placed;
    }
    const step = {
      name: { key: 'objects.steps.place', params: { kind: entry.label } },
      stage: 'objects',
    } as const;
    const place = { ...node, level, owner: placing.owner };
    return (
      placeLandscapeObject(model, deps.history, scope.subMap, deps.grounds, entry.kind, place, step) === null
    );
  };
  const place = (at: Tile): void => {
    const placing = deps.placing(at);
    const refusal = refusalAt(at, placing);
    if (refusal !== null) {
      refused(refusal);
      return;
    }
    ownEdit = true;
    try {
      if (!placeAt(at, placing)) return;
    } finally {
      ownEdit = false;
    }
    placedAt = at;
    draw();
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
      deps.took({ thing: 'herd', species: animal.species });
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
  const holdAlt = (held: boolean): void => {
    if (altHeld === held) return;
    altHeld = held;
    draw();
  };
  const options = { signal: lifetime.signal };
  window.addEventListener('keydown', (event) => event.key === 'Alt' && holdAlt(true), options);
  window.addEventListener('keyup', (event) => event.key === 'Alt' && holdAlt(false), options);
  window.addEventListener('blur', () => holdAlt(false), options);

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
          if (altHeld || hover?.offMap === true) return;
          // A person's press starts a squad, which the release lays.
          if (isPerson(deps.placing(at).entry)) {
            squad = { from: at, to: at };
            draw();
            return;
          }
          place(at);
          placedOnPress = true;
        },
        dropped() {
          squad = null;
          draw();
        },
        hovering(at, offMap) {
          if (at?.col !== placedAt?.col || at?.row !== placedAt?.row) placedAt = null;
          hover = at === null ? null : { at, offMap };
          if (squad !== null && at !== null && !offMap) squad = { from: squad.from, to: at };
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
          if (pressPlaced) return;
          if (press.alt) take(at, press);
          else if (hover?.offMap === true) refused(words.refusals.outsideMap);
          else place(at);
        },
        cancelled() {
          armed = false;
          squad = null;
          hover = null;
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
      hover = null;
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
      map.ghost(null);
    },
  };
}
