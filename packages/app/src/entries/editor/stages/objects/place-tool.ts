import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import { type MapModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import { landscapeRefusal, placeLandscapeObject } from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { NodeRange } from '../../layers/range.js';
import type { MapPick, MapPress } from '../../shell/armed.js';
import type { ToolHint, ToolMouse } from '../../shell/mouse-line.js';
import type { CatalogueEntry } from './catalogue.js';
import type { GhostView } from './ghost.js';

/** The map as „Postaw” uses it. */
export interface ObjectsMap {
  /** Arm the map for `pick`, ending any pick armed before. */
  arm(pick: MapPick): void;
  /** End the armed pick without calling it cancelled. */
  release(): void;
  readonly canvas: HTMLElement;
  /** The node under a client point of the map, or null off the map or over the interface. */
  nodeAt(clientX: number, clientY: number): Tile | null;
  /** What the tool does with the mouse and the keys now, or null once it is put down. */
  setMouse(mouse: ToolMouse | null): void;
  /** Bring the nodes of `box` into view when none of them shows. */
  reveal(box: NodeRange): void;
  /** Show the ghost, or hide it with null. */
  ghost(view: GhostView | null): void;
  /** The name of the building whose walls stand on node `(hx, hy)` in the world the view shows, null
   *  for none: the game clears the landscape objects there when it places the building. */
  buildingAt(hx: number, hy: number): string | null;
  /** The node of the landscape object drawn front-most under a client point; null for none. */
  objectAt(clientX: number, clientY: number): Tile | null;
  /** An owner's colour on the map. */
  ownerColour(player: number): number;
}

/** What „Postaw” places now. */
export interface Placing {
  readonly entry: CatalogueEntry;
  readonly level: number;
  readonly owner: number | null;
}

export interface PlaceToolDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  readonly history: History;
  readonly grounds: GroundTable;
  readonly map: ObjectsMap;
  /** The sprite the map's loader gives a kind at a level. */
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  /** The label of the kind of a graphic name, the graphic name itself where the catalogue lacks it. */
  readonly labelOf: (name: string) => string;
  /** The amount a deposit of the placing's kind holds at its level, as the game sizes it, with its
   *  resource's tint; null for a kind that is no deposit. */
  readonly amount: (placing: Placing) => GhostView['amount'];
  readonly toast: (text: string) => void;
  readonly placing: () => Placing;
  /** Alt + click took the object standing on a node: its kind, level and owner. */
  readonly took: (name: string, level: number, owner: number | null) => void;
  /** Esc or the right button put the tool down. */
  readonly putDown: () => void;
}

/** The keys the mouse line names for „Postaw”, as the keyboard prints them. */
const ALT_KEY = 'Alt';
const ESC_KEY = 'Esc';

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
 * „Postaw” (UI.md "Tools"): each click places one object of the chosen kind, level and owner as one
 * undo step and the tool stays armed; a spot the placement refuses, off the map too, shows the ghost
 * with a cross and the reason, naming what stands there, which also replaces the left button's hint, and
 * a click there places nothing. Alt + click takes the kind, level and owner of the object drawn
 * front-most under the pointer, and while Alt is held the hint says so. The ghost hides over the object
 * just placed until the pointer leaves its node or the history steps.
 */
export function createPlaceTool(deps: PlaceToolDeps): PlaceTool {
  const { words, model, map } = deps;
  const { terrain } = model.main;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const lifetime = new AbortController();
  let armed = false;
  let hover: { readonly at: Tile; readonly offMap: boolean } | null = null;
  /** The node of the object just placed, until the pointer leaves it or the history steps. */
  let placedAt: Tile | null = null;
  /** Set while the tool's own placement changes the map. */
  let ownEdit = false;
  let altHeld = false;
  /** The sprite of the kind and level the ghost shows, by `name:level`. */
  let sprite: { readonly key: string; readonly sprite: MapObjectSprite | null } | null = null;
  let wanted = '';
  const takeKey: ToolHint = {
    inputs: [{ key: ALT_KEY }, { joint: '+' }, { mouse: 'left' }],
    does: words.mouse.takes,
  };
  const putDownKey: ToolHint = {
    inputs: [{ mouse: 'right' }, { joint: '/' }, { key: ESC_KEY }],
    does: words.mouse.putsDown,
  };
  // While Alt is held the left button's hint says what Alt + click does already.
  const tellMouse = (left: string): void =>
    map.setMouse({ left, keys: altHeld ? [putDownKey] : [takeKey, putDownKey] });

  /** Why a click on `at` places nothing, naming what stands there; null where it places. */
  const refusalAt = (at: Tile, placing: Placing): string | null => {
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    const refusal = landscapeRefusal(terrain, deps.grounds, placing.entry.kind, place);
    if (refusal === 'taken') {
      const name = terrain.names.objects[terrain.lanes.objectType[at.row * nodeWidth + at.col] ?? NO_OBJECT];
      return name === undefined
        ? words.refusals.taken
        : formatMessage(words.refusals.takenBy, { thing: deps.labelOf(name) });
    }
    if (refusal !== null) return words.refusals[refusal];
    const building = map.buildingAt(at.col, at.row);
    return building === null ? null : formatMessage(words.refusals.takenBy, { thing: building });
  };
  const draw = (): void => {
    if (!armed) return;
    const placing = deps.placing();
    const key = `${placing.entry.kind.name}:${placing.level}`;
    if (key !== wanted) {
      wanted = key;
      void deps.sprite(placing.entry.kind.name, placing.level).then((drawn) => {
        if (wanted !== key) return;
        sprite = { key, sprite: drawn };
        draw();
      });
    }
    const placesText = formatMessage(words.mouse.places, { kind: placing.entry.label });
    if (hover === null) {
      tellMouse(altHeld ? words.mouse.takes : placesText);
      map.ghost(null);
      return;
    }
    const { at, offMap } = hover;
    const reason = offMap ? words.refusals.outsideMap : refusalAt(at, placing);
    const refusedText = reason === null ? null : formatMessage(words.mouse.refused, { reason });
    tellMouse(altHeld ? words.mouse.takes : (refusedText ?? placesText));
    const overPlaced = placedAt !== null && at.col === placedAt.col && at.row === placedAt.row;
    map.ghost(
      overPlaced || altHeld
        ? null
        : {
            sprite: sprite?.key === key ? sprite.sprite : null,
            hx: at.col,
            hy: at.row,
            ring: placing.owner === null ? null : map.ownerColour(placing.owner),
            amount: deps.amount(placing),
            refusal: reason,
          },
    );
  };
  const place = (at: Tile): void => {
    const placing = deps.placing();
    if (refusalAt(at, placing) !== null) return;
    const step = {
      name: { key: 'objects.steps.place', params: { kind: placing.entry.label } },
      stage: 'objects',
    } as const;
    const place = { hx: at.col, hy: at.row, level: placing.level, owner: placing.owner };
    ownEdit = true;
    try {
      const refused = placeLandscapeObject(
        model,
        deps.history,
        null,
        deps.grounds,
        placing.entry.kind,
        place,
        step,
      );
      if (refused !== null) return;
    } finally {
      ownEdit = false;
    }
    placedAt = at;
    draw();
  };
  /** Take the object drawn under the press, else the one on its node. */
  const take = (at: Tile, press: MapPress): void => {
    const drawn = map.objectAt(press.clientX, press.clientY) ?? at;
    const node = drawn.row * nodeWidth + drawn.col;
    const type = terrain.lanes.objectType[node] ?? NO_OBJECT;
    const name = terrain.names.objects[type];
    if (type === NO_OBJECT || name === undefined) {
      deps.toast(words.nothingToPick);
      return;
    }
    const owner = terrain.lanes.objectOwner[node] ?? NO_OWNER;
    deps.took(name, terrain.lanes.objectLevel[node] ?? 0, owner === NO_OWNER ? null : owner);
  };
  // An undo or redo changes what stands where, and ends the hiding over the object just placed.
  const stop = model.listen((change) => {
    if (change.kind !== 'nodes' || change.subMap !== null || change.lane !== 'objectType') return;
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
        hovering(at, offMap) {
          if (at?.col !== placedAt?.col || at?.row !== placedAt?.row) placedAt = null;
          hover = at === null ? null : { at, offMap };
          draw();
        },
        picked(at, _size, press) {
          if (press.alt) take(at, press);
          else if (hover?.offMap !== true) place(at);
        },
        cancelled() {
          armed = false;
          hover = null;
          map.ghost(null);
          map.setMouse(null);
          deps.putDown();
        },
      });
      draw();
    },
    release() {
      if (!armed) return;
      armed = false;
      hover = null;
      map.ghost(null);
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
