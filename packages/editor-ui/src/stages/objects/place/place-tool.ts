import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { BuildingHouse, FreeNodes, GroundCover, LandscapeKind } from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import type { GroundTable } from '@open-northland/map-format';
import type { MapObjectSprite } from '@open-northland/render';
import { components } from '@open-northland/sim';
import { isFieldKey } from '@open-northland/ui/hotkeys';
import type { Tile } from '@open-northland/world-view/picking';
import { LEFT_HELD } from '../../../controls/pointer-buttons.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { ALT_NAME, ESC_NAME, ESCAPE_KEY } from '../../../shell/keys.js';
import type { MapPress } from '../../../shell/map/armed.js';
import type { ToolHint } from '../../../shell/status/mouse-line.js';
import { PLAIN_TINT } from '../amounts.js';
import { type CatalogueEntry, isFigureEntry } from '../catalogue/entries.js';
import type { GhostView } from '../ghost.js';
import type { ObjectsMap } from '../map.js';
import type { OwnedPlacing } from '../owned/placing.js';
import type { PersonKit } from '../owned/placing-kit.js';
import type { ThingOn } from '../replacing.js';
import { type HeldPlacing, pressPlacing } from './held.js';
import { createPlacement } from './placement.js';
import type { Replacement } from './replacement.js';
import { createRuns, type Run, runsAsLine } from './run.js';
import { createSquads, type SquadDrag } from './squad.js';
import { type OwnedAt, type Taken, takenAt } from './take.js';
import { createPlaceTrials, plainTrial } from './trials.js';

/** What one click of „Postaw” places on a node: the kind, its level and its owner, a person's kit, and
 *  why what the author chose takes nothing there before the node's own rules ask, null where it takes
 *  this kind. */
export interface Placing {
  readonly entry: CatalogueEntry;
  readonly level: number;
  readonly owner: number | null;
  readonly infinite?: boolean;
  readonly kit?: PersonKit | undefined;
  /** The look and stage a building is put up at; null or absent for any other kind. */
  readonly house?: BuildingHouse | null | undefined;
  readonly refusal: string | null;
  /** The label of the group the kind was drawn from, which names a press of several copies. */
  readonly drawnFrom?: string | undefined;
}

export type Unit = MapModel['main']['script']['units'][number];

/** How a drag of the tool reports back: the left button's hint, why a press laid nothing, and its edit
 *  of the map as the tool's own, which hands back what the edit returned. */
export interface DragFeedback {
  readonly tell: (left: string) => void;
  readonly refused: (reason: string) => void;
  readonly ownEdit: <T>(edit: () => T) => T;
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
  readonly ownedAt: OwnedAt;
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
  /** Every landscape kind of the content by name, whose section the words of a replacement count. */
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

const isSignpost = (entry: CatalogueEntry): boolean => entry.thing === 'owned' && entry.kind === 'signpost';

/** The key the mouse line names for a straight run, as the keyboard prints it. */
const SHIFT_KEY = 'Shift';

/** How far apart the game keeps a player's signposts, in hexes. */
const SIGNPOST_SPACING_NODES = components.SIGNPOST_SPACING_NODES;

/** What a drag of the left button does: place copies as it goes, or lay people in ranks or a run of
 *  palisade once the button comes up. */
type Drag =
  | { readonly kind: 'held'; readonly held: HeldPlacing }
  | { readonly kind: 'squad'; readonly laid: SquadDrag }
  | { readonly kind: 'run'; readonly run: Run };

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

/** „Postaw” placing singly: a press places one object and its drag another on each node it reaches clear
 *  of those before, all one undo step, and the tool stays armed; a refused spot shows the ghost crossed
 *  with its reason and places nothing. A person's or a palisade's press places on the release: a drag
 *  lays a squad in ranks or a wall run, as one step. */
export function createPlaceTool(deps: PlaceToolDeps): PlaceTool {
  const { words, model, scope, map } = deps;
  const lifetime = new AbortController();
  let armed = false;
  let hover: { readonly at: Tile; readonly offMap: boolean } | null = null;
  /** The node of the object just placed, until the pointer leaves it or the history steps. */
  let placedAt: Tile | null = null;
  /** Set while the tool's own placement changes the map. */
  let ownEdit = false;
  const asOwnEdit = <T>(edit: () => T): T => {
    ownEdit = true;
    try {
      return edit();
    } finally {
      ownEdit = false;
    }
  };
  let altHeld = false;
  let drag: Drag | null = null;
  /** Whether the press placed as it landed or its drag ended before the button came up, so the release
   *  places nothing more. */
  let spent = false;
  let shiftHeld = false;
  /** The sprite of the kind and level the ghost shows, by `name:level`. */
  let sprite: { readonly key: string; readonly sprite: MapObjectSprite | null } | null = null;
  let wanted = '';
  const takeKey: ToolHint = {
    inputs: [{ key: ALT_NAME }, { joint: '+' }, { mouse: 'left' }],
    does: words.mouse.takes,
  };
  const squadKey: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.squad };
  const runKey: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.run };
  const heldKey: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.repeats };
  const cancelKey: ToolHint = {
    inputs: [{ mouse: 'right' }, { joint: '/' }, { key: ESC_NAME }],
    does: words.mouse.cancelsStroke,
  };
  const runKeys: readonly ToolHint[] = [
    { inputs: [{ key: SHIFT_KEY }], does: words.mouse.straight },
    cancelKey,
  ];
  // While Alt is held the left button's hint says what Alt + click does already; `lays` says what a drag
  // of the kind lays. A drag says how to take it back, a run's also how to keep it straight.
  const tellMouse = (left: string, lays: ToolHint | null = null): void =>
    map.setMouse({
      left,
      right: drag === null ? words.mouse.erasesSection : words.mouse.cancelsStroke,
      keys:
        drag === null
          ? [...(altHeld ? [] : [takeKey]), ...(lays === null ? [] : [lays]), ...deps.keys()]
          : drag.kind === 'run'
            ? runKeys
            : [cancelKey],
    });
  /** The hint of what a drag of `entry` lays. */
  const dragKeyOf = (entry: CatalogueEntry): ToolHint =>
    isFigureEntry(entry) ? squadKey : runsAsLine(deps.linePosts, entry) ? runKey : heldKey;
  /** A click that placed nothing says why, as the ghost said before it. */
  const refused = (reason: string): void => deps.toast(formatMessage(words.scatter.nothing, { reason }));
  const trials = createPlaceTrials(deps);
  const placement = createPlacement({ ...deps, trials });
  const squads = createSquads({
    ...deps,
    ownedTrial: trials.ownedTrial,
    tell: (left) => tellMouse(left),
    refused,
    ownEdit: asOwnEdit,
  });
  const runs = createRuns({
    ...deps,
    landscapeText: trials.landscapeText,
    ghostSprite: () => (sprite?.key === wanted ? sprite.sprite : null),
    tell: (left) => tellMouse(left),
    refused,
    ownEdit: asOwnEdit,
  });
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
    if (drag?.kind === 'run') {
      runs.draw(drag.run, shiftHeld);
      return;
    }
    if (drag?.kind === 'squad' && entry.thing === 'owned') {
      squads.draw(drag.laid, entry, placing);
      return;
    }
    if (hover === null) {
      tellMouse(altHeld ? words.mouse.takes : placesText, dragKey);
      map.ghost(null);
      map.units.hover(null, false);
      return;
    }
    const { at, offMap } = hover;
    const trial = offMap ? plainTrial(words.refusals.outsideMap) : trials.trialAt(at, placing);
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
    const shown = entry.thing === 'owned' && !offMap ? trials.ownedTrial(at, entry, placing).shown : null;
    map.units.hover(shown?.kind === 'building' ? [shown] : null, reason !== null);
    // A herd shows each node an animal takes, and how many of the herd fit where fewer do.
    const herd = entry.thing === 'herd' && reason === null ? trials.herdPlan(at, placing.level, trial) : [];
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
  /** Lay the people of a drag as one undo step, a drag that stayed on its node placing one as a click. */
  const lay = (laid: SquadDrag): void => {
    if (laid.from.col === laid.to.col && laid.from.row === laid.to.row) {
      place(laid.from);
      return;
    }
    const placing = deps.placing(laid.from);
    const { entry } = placing;
    if (entry.thing !== 'owned') return;
    if (squads.lay(laid, entry, placing)) placedAt = laid.to;
    draw();
  };
  const place = (at: Tile): void => {
    const placing = deps.placing(at);
    const trial = trials.trialAt(at, placing);
    if (trial.refusal !== null) {
      refused(trial.refusal);
      return;
    }
    /** Why the placement placed nothing, once it ran. */
    let missed: string | null = null;
    const run = (): boolean =>
      asOwnEdit(() => {
        missed = placement.place(at, placing, trial);
        return missed === null;
      });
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
    const unit = entry.thing === 'owned' ? trials.ownedTrial(at, entry, placing).unit : null;
    const step = { key: 'objects.steps.replace', params: { kind: entry.label, old: replaced.text } };
    deps.replace({ cleared, step, unit, place: run, placed, failed });
  };
  /** Press on node `at`: the copies of a held press, or where „Zastępuj” takes a unit off, one placement
   *  as a click's, which asks first. */
  const press = (at: Tile): void => {
    const placing = deps.placing(at);
    if (trials.trialAt(at, placing).cleared.units.size > 0) {
      place(at);
      return;
    }
    const held = pressPlacing({ ...deps, trials, placement, ownEdit: asOwnEdit }, at);
    drag = { kind: 'held', held };
    if (held.placed > 0) placedAt = at;
    draw();
  };
  /** The drag ends without laying anything: the copies of a held press stay, or with `cancel` go, and one
   *  that placed none says why its node took nothing. */
  const endDrag = (cancel: boolean): void => {
    const ending = drag;
    drag = null;
    if (ending === null) return;
    spent = true;
    if (ending.kind === 'run') runs.clear();
    if (ending.kind !== 'held') return;
    const { held } = ending;
    if (cancel) held.cancel();
    else held.end();
    if (!cancel && held.placed === 0 && held.pressRefusal !== null) refused(held.pressRefusal);
  };
  /** The tool leaves the map, its drag ended as `cancel` says. */
  const putAway = (cancel: boolean): void => {
    endDrag(cancel);
    armed = false;
    hover = null;
    map.signposts.hold(null);
    map.ghost(null);
    map.units.hover(null, false);
    map.setMouse(null);
  };
  /** Take the landscape object drawn under the press, else the one on its node, else the node's shoal,
   *  else an animal standing there. */
  const take = (at: Tile, press: MapPress): void => {
    const taken = takenAt(scope, map.objectAt(press.clientX, press.clientY) ?? at, at, deps.ownedAt);
    if (taken !== null) deps.took(taken);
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
    if (drag?.kind === 'run') draw();
  };
  const options = { signal: lifetime.signal };
  // The right button's menu press during a drag takes it back, where no move told of it.
  map.canvas.addEventListener(
    'contextmenu',
    () => {
      if (drag === null) return;
      endDrag(true);
      draw();
    },
    options,
  );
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
  // A drag whose button came up unseen, as the window or the pointer's capture was lost, keeps what it
  // placed and lays nothing; in the capture phase, before the move hovers the map.
  const endUnheld = (event: PointerEvent): void => {
    if (drag === null || (event.buttons & LEFT_HELD) !== 0) return;
    endDrag(false);
    draw();
  };
  window.addEventListener('pointermove', endUnheld, { ...options, capture: true });
  map.canvas.addEventListener('lostpointercapture', endUnheld, options);
  window.addEventListener(
    'blur',
    () => {
      if (drag === null) return;
      endDrag(false);
      draw();
    },
    options,
  );
  // Esc takes the drag back and keeps the tool, before the shell hears it and puts the tool down; in the
  // capture phase, as the brush's stroke hears it.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== ESCAPE_KEY || drag === null || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isFieldKey(event)) return;
      event.preventDefault();
      event.stopPropagation();
      endDrag(true);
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
          spent = false;
          if (altHeld || hover?.offMap === true) return;
          const placing = deps.placing(at);
          // A person's press starts a squad, and a palisade's a run, which the release lays.
          if (isFigureEntry(placing.entry)) {
            drag = { kind: 'squad', laid: { from: at, to: at } };
            draw();
            return;
          }
          const started = runs.start(at, placing);
          if (started !== null) {
            drag = { kind: 'run', run: started };
            draw();
            return;
          }
          press(at);
          spent = true;
        },
        dropped() {
          endDrag(true);
          draw();
        },
        hovering(at, offMap) {
          if (at?.col !== placedAt?.col || at?.row !== placedAt?.row) placedAt = null;
          const last = drag?.kind === 'held' && at !== null && !offMap ? drag.held.reach(at) : null;
          if (last !== null) placedAt = last;
          hover = at === null ? null : { at, offMap };
          if (drag?.kind === 'squad' && at !== null && !offMap)
            drag = { kind: 'squad', laid: { from: drag.laid.from, to: at } };
          if (drag?.kind === 'run' && at !== null) drag.run.to = at;
          draw();
        },
        picked(at, _size, press) {
          const released = drag;
          const pressSpent = spent;
          endDrag(false);
          spent = false;
          if (released?.kind === 'squad' && !press.alt) {
            lay(released.laid);
            return;
          }
          if (released?.kind === 'run') {
            if (runs.end(released.run, shiftHeld)) placedAt = released.run.to;
            draw();
            return;
          }
          if (pressSpent) return;
          if (press.alt) take(at, press);
          else if (hover?.offMap === true) refused(words.refusals.outsideMap);
          else place(at);
        },
        cancelled() {
          putAway(true);
          deps.putDown();
        },
      });
      draw();
    },
    release() {
      if (!armed) return;
      putAway(false);
      map.release();
    },
    refresh: draw,
    takeAt: (at, press) => take(at, press),
    dispose() {
      endDrag(false);
      armed = false;
      lifetime.abort();
      stop();
      stopSpots();
      map.signposts.hold(null);
      runs.dispose();
      map.ghost(null);
    },
  };
}
