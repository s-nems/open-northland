import { landscapeSectorsOf } from '@open-northland/audio';
import {
  empireInventoryOf,
  type FrameIndexReader,
  type MinimapFeature,
  networkInventoryOf,
  RENDER_FRAME_INDEX_READERS,
  signpostOverlayIndex,
} from '@open-northland/render/data';
import {
  entitiesWith,
  entityById,
  indexesOf,
  positionedWithin,
  type SignpostReachView,
  type TileBox,
  type WorldSnapshot,
} from '@open-northland/sim';
import { gearTalliesOf } from '@open-northland/world/game/assistant-shortages';
import {
  actorIdsOf,
  fatherOf,
  flagHolderOf,
  homeFamiliesOf,
  isAdult,
  isBuilding,
  isSettler,
  needsRuleEnabled,
  peaceHoldsUntilTickOf,
  settlersOfTrade,
  staffOf,
  storageCapacityFactorOf,
  supplyRunsTo,
} from '@open-northland/world/game/snapshot/index';
import { readMinimapIndexes } from '@open-northland/world-view/minimap/dots';
import { standingNodesRevision } from '@open-northland/world-view/minimap/live-objects';
import { armyTalliesOf, seatStandings } from '../../hud/summary/standings.js';
import { restingBuildingsOf } from '../../hud/tool-panel/messages/workshop-stalls.js';
import { assistantBookingsOf } from '../assistant/bookings.js';
import { flagHoldingsOf } from '../foreign-flags.js';
import { ownRoadSiteAt } from '../runtime/own-road-sites.js';
import { builderSitesOf } from '../unit-controls/highlights/own-building-picks.js';
import { buildingsIn } from './building-buckets.js';
import { SEASONED_FIGHTERS } from './experience-stars.js';
import { computeSettlerBubbles } from './settler-bubbles.js';

/** A box holding no tile: a read that only registers the position index. */
const NO_TILES: TileBox = { minX: 0, minY: 0, maxX: -1, maxY: -1 };
/** An id no entity takes: a read that only registers its index. */
const NO_ENTITY = -1;
/** A seat and a building type nothing has: a read that only registers its index. */
const NO_SEAT = -1;
const NO_TYPE = -1;
/** Nobody and no good: reads that only register their index. */
const NOBODY: ReadonlySet<number> = new Set();
const NO_GOODS: ReadonlyMap<number, MinimapFeature> = new Map();

/** The home and the child the last `families` and `parents` reads found: while they still answer, the
 *  next read walks no entities, so a bench reading per delta measures the indexes and not the search. */
let firstHome = NO_ENTITY;
let firstChild = NO_ENTITY;

/** A frame index read that may need the seat's signpost reach, which the runtime asks the host for. */
export interface AppFrameIndexReader extends FrameIndexReader {
  read(
    snapshot: WorldSnapshot,
    seat: number | null,
    signpostReach?: (player: number) => SignpostReachView | null,
  ): void;
}

/** Every snapshot index a running game's frame keeps on its mirror over a developed map, one entry per
 *  reader: render's, then the HUD messages' and the projections'. A bench registers them to measure the
 *  runtime's per-delta upkeep; a reader added to the frame belongs here too. */
export const FRAME_INDEX_READERS: readonly AppFrameIndexReader[] = [
  ...RENDER_FRAME_INDEX_READERS,
  {
    // The HUD bar's stock row for a playing seat (`buildHud`).
    name: 'empire inventory',
    read: (snapshot, seat, signpostReach) => {
      if (seat !== null && signpostReach !== undefined) empireInventoryOf(snapshot, signpostReach(seat));
    },
  },
  {
    name: 'signpost networks',
    read: (snapshot) => {
      const post = signpostOverlayIndex(snapshot).posts.values().next().value;
      if (post !== undefined) networkInventoryOf(snapshot, post.id);
    },
  },
  {
    // The system bar's standings strip, read every frame a spectator watches no single seat.
    name: 'observer standings',
    read: (snapshot, seat) => {
      if (seat === null) seatStandings(snapshot, [NO_SEAT], () => 'undecided');
    },
  },
  {
    // A seat's army in the standings breakdown, read every frame while it is open.
    name: 'observer army',
    read: (snapshot, seat) => {
      if (seat === null) armyTalliesOf(snapshot);
    },
  },
  { name: 'needs rule', read: (snapshot) => needsRuleEnabled(snapshot) },
  // The system bar's peace countdown, read every frame.
  { name: 'peace rule', read: (snapshot) => peaceHoldsUntilTickOf(snapshot) },
  // A storehouse's shelves in the building panel and the storage-full note.
  { name: 'storage rule', read: (snapshot) => storageCapacityFactorOf(snapshot) },
  { name: 'actors', read: (snapshot) => actorIdsOf(snapshot) },
  { name: 'minimap layers', read: (snapshot) => readMinimapIndexes(snapshot) },
  { name: 'minimap standing nodes', read: (snapshot) => standingNodesRevision(snapshot, NO_GOODS) },
  { name: 'construction signs', read: (snapshot) => entitiesWith(snapshot, 'UnderConstruction') },
  { name: 'assistant gear tallies', read: (snapshot) => gearTalliesOf(snapshot) },
  { name: 'settler bubbles', read: (snapshot) => computeSettlerBubbles(snapshot, NO_SEAT, NOBODY) },
  { name: 'star wearers', read: (snapshot) => indexesOf(snapshot).get(SEASONED_FIGHTERS) },
  { name: 'position buckets', read: (snapshot) => positionedWithin(snapshot, NO_TILES) },
  // The door badges read it every frame, the road tool's entrances while the tool is held.
  { name: 'building position buckets', read: (snapshot) => buildingsIn(snapshot, NO_TILES) },
  // The object ambience reads it on every frame that advanced a tick.
  { name: 'landscape sound sectors', read: (snapshot) => landscapeSectorsOf(snapshot) },
  { name: 'staff', read: (snapshot) => staffOf(snapshot, NO_ENTITY) },
  // A locked upgrade's discovery progress reads it while the building panel shows the house.
  { name: 'settlers by trade', read: (snapshot) => settlersOfTrade(snapshot, NO_SEAT, NO_TYPE) },
  // The workshop stall sweep reads both once a second.
  { name: 'resting buildings', read: (snapshot) => restingBuildingsOf(snapshot, NO_SEAT, NO_TYPE) },
  { name: 'supply runs', read: (snapshot) => supplyRunsTo(snapshot, NO_ENTITY) },
  // The road tool's cancel line reads it per frame while Alt is held.
  { name: 'road sites by node', read: (snapshot) => ownRoadSiteAt(snapshot, NO_ENTITY, 0, 0) },
  // The builder site pick's highlight reads it per frame while the pick is armed.
  { name: 'builder sites by owner', read: (snapshot) => builderSitesOf(snapshot, NO_ENTITY) },
  // The selection cursor's hover reads it whenever the pointer, the camera or the snapshot moves.
  { name: 'flag holders', read: (snapshot) => flagHolderOf(snapshot, NO_ENTITY, NO_SEAT) },
  // The sprite pool hides other seats' work flags, read every frame.
  { name: 'flag holdings', read: (snapshot) => flagHoldingsOf(snapshot) },
  // The assistant window reads it per frame while it is open.
  { name: 'assistant bookings', read: (snapshot) => assistantBookingsOf(snapshot, NO_SEAT) },
  {
    name: 'families',
    // The grouping registers on the first home anybody lives in, as a door badge's read does.
    read: (snapshot) => {
      if (homeFamiliesOf(snapshot, firstHome) !== undefined) return;
      for (const e of snapshot.entities) {
        if (isBuilding(e) && homeFamiliesOf(snapshot, e.id) !== undefined) {
          firstHome = e.id;
          return;
        }
      }
    },
  },
  {
    name: 'parents',
    // A notice naming a child reads its father once.
    read: (snapshot) => {
      const known = entityById(snapshot, firstChild);
      if (known !== undefined && isSettler(known) && !isAdult(known)) {
        fatherOf(snapshot, known);
        return;
      }
      for (const e of snapshot.entities) {
        if (isSettler(e) && !isAdult(e)) {
          firstChild = e.id;
          fatherOf(snapshot, e);
          return;
        }
      }
    },
  },
];
