import { formatMessage, messages } from '@open-northland/i18n';
import type { TargetMark } from '@open-northland/render';
import type { Command, Entity, Paper, PlayerCommand } from '@open-northland/sim';
import {
  type ActiveLine,
  createLineTool,
  type LineNode,
  type LinePreviewNode,
  type LineTool,
  type LitNodes,
} from '@open-northland/world-view/placement/line-tool';
import {
  type KitPiece,
  type LaidPiece,
  nextPiece,
  type OpenJoint,
  openJoints,
  type PiecePlan,
  type PlannedPiece,
  pieceAfter,
  planPiece,
} from '@open-northland/world-view/placement/wall-pieces';
import type { PlacementStrip } from '../dom/placement-strip.js';
import type { PanelContext } from './context.js';
import { createRoadCancelLine } from './road-cancel.js';

/** `standingWall` is the admin tool's wall line: it lays finished walls through the trusted channel.
 *  `piece` is the stone wall tool, which lays one piece of its kit a click. */
export type PalisadePlacementMode = 'wall' | 'gate' | 'standingWall' | 'piece';

/**
 * Original behavior: a wall line accepts twenty moves after its starting marker, and its pathfinder
 * detours around an obstacle.
 *
 * Approximation: a free line runs where the cursor draws it on screen; a blocked one takes a shortest
 * detour over the hex lattice that keeps each step nearest the drawn line. The original's own choice
 * among equally short detours is unconfirmed.
 */
export const PALISADE_LINE_MAX_EDGES = 20;

/** A road line takes the wall line's budget and routing. Project rule: no source gives a road line's
 *  length, so it follows the wall's. */
export const ROAD_LINE_MAX_EDGES = PALISADE_LINE_MAX_EDGES;

export interface PalisadeGateProbeView {
  /** The orientation the sim picked for this node, or null when no authored row suits it. */
  readonly gfxIndex: number | null;
  readonly canConvert: boolean;
  readonly center: Entity | null;
  readonly span: readonly { readonly hx: number; readonly hy: number }[];
}

/** The gate the gate tool would cut in: its orientation row at the span's centre node. The stone wall
 *  tool's held piece draws the same way, at the node it would be laid on. */
export interface GatePreview {
  readonly col: number;
  readonly row: number;
  readonly gfxIndex: number;
  readonly ok: boolean;
  /** The wall pieces a click lays after this one to close the wall. */
  readonly more?: readonly { readonly col: number; readonly row: number; readonly gfxIndex: number }[];
}

/** The owner and tribe a wall or road line lays for. */
export type PlacementSide = { readonly owner: number; readonly tribe: number };

/** A look a placement stands, as the construction window offers it. */
export interface HouseLook {
  /** The look's row in `content.buildingLooks`, which the placement command, probe and ghost all name. */
  readonly look: number;
  readonly typeId: number;
  /** The last stage the look draws, which a standing building is raised to. */
  readonly topStage: number;
}

/** The looks a seat's placements stand, read off the content. */
export interface HouseLookSource {
  /** The looks a seat building with `nation` may start `typeId` as, its default look first; empty where
   *  the nation builds no such type. */
  offered(typeId: number, nation: number): readonly HouseLook[];
  /** The look the admin tool stands `typeId` as for a seat of `nation`: the nation's default look, else
   *  the first default look any set has of the type. */
  standing(typeId: number, nation: number): HouseLook | undefined;
}

/** A look held for placement, and the plan paying for it, if any. */
export interface BuildingPick extends HouseLook {
  readonly paper: Paper | null;
  /** The admin tool's pick: it stands finished for `owner` through the trusted channel, past the
   *  technology gate, on its look's top stage. */
  readonly standing?: { readonly owner: number };
}

/** What the admin tool stands finished: a line of wall or road, or a building as one look of its type. */
export type StandingStructure =
  | { readonly kind: 'wall' }
  | { readonly kind: 'road' }
  | { readonly kind: 'building'; readonly typeId: number };

/** The sim's placement rule for a look at a node: `techWaived` drops the technology gate (a paper, the
 *  admin tool) and `owner` reads that seat's ground rule. */
export type CanPlaceAt = (
  look: number,
  col: number,
  row: number,
  techWaived?: boolean,
  owner?: number,
) => boolean;

/** {@link CanPlaceAt} awaiting the sim's answer as of now, as a click decides. */
export type AskPlaceAt = (...args: Parameters<CanPlaceAt>) => Promise<boolean>;

/** A paper or the admin tool waives a building's technology gate. Its ground rules still apply, but a paper's
 *  building may stand near an enemy army. */
export function techWaived(pick: BuildingPick): boolean {
  return pick.paper !== null || pick.standing !== undefined;
}

/** The seat whose ground rule a pick's probe reads: the owner the admin tool stands it for, else the
 *  local seat (undefined). */
export function probeOwner(pick: BuildingPick): number | undefined {
  return pick.standing?.owner;
}

/** A held road line: the side it lays for, and whether it lays finished road through the trusted
 *  channel (the admin tool) rather than ordering sites. */
interface RoadHold {
  readonly side: PlacementSide;
  readonly standing: boolean;
}

/** The walls a gate can go into now, lit span by span. */
export interface GateSites extends LitNodes {
  /** The centre of the lit span nearest to a node on it, or null off every span. */
  centerFor(col: number, row: number): LineNode | null;
  /** The walls on those spans, outlined as the gate's candidates. */
  readonly highlight: readonly TargetMark[];
}

/** The placement rules as a click asks them: each awaits the sim's answer as of now. */
export interface PlacementClickAsks {
  readonly askPlaceAt: AskPlaceAt;
  /** Resolves once the wall answers within `reach` nodes of `anchor` and `owner`'s built nodes are
   *  current, so the line decided next reads them through the synchronous rules. */
  readonly palisadeLineReady: (
    gfxIndex: number,
    owner: number,
    anchor: LineNode,
    reach: number,
  ) => Promise<void>;
  readonly askPalisadeGate: (col: number, row: number) => Promise<PalisadeGateProbeView | null>;
  /** Resolves once the road answers within `reach` nodes of `anchor` are current. */
  readonly roadLineReady: (anchor: LineNode, reach: number) => Promise<void>;
}

/** How a line tool's click ends: `keep` (Ctrl/Cmd) draws on from the laid line, `holds` keeps the tool
 *  after a line is laid. */
interface LineClickSpec {
  readonly keep: boolean;
  readonly holds: boolean;
  readonly showStrip: () => void;
}

/** The road tool's line under the cursor: `cancel` marks the sites an Alt line withdraws as `open`. */
export interface RoadPreview {
  readonly nodes: readonly LinePreviewNode[];
  readonly cancel: boolean;
  /** The line has its first click, so its first node marks where it starts. */
  readonly anchored: boolean;
}

/** A piece ordered in this hold that the world may not show yet. */
interface OrderedPiece extends LaidPiece {
  /** `performance.now()` at the order. */
  readonly orderedAt: number;
}

/** How long an ordered piece counts as laid without the world showing it: past the input delay of a
 *  networked game, short enough that a refused piece frees its joint while the tool is still held. */
const ORDER_GRACE_MS = 3000;

const NO_PIECES: readonly LaidPiece[] = [];

export interface PlacementDeps {
  readonly ctx: PanelContext;
  /** The strip that names the held building while placing. */
  readonly strip: PlacementStrip;
  /** typeId → display label for the strip. */
  readonly labelByType: ReadonlyMap<number, string>;
  /** Submit the `placeBuilding` command (the one-way seam). */
  readonly enqueue: (command: PlayerCommand) => void;
  /** Convert a client (CSS) point to a map tile, or `null` off the map - the placement target. */
  readonly screenToTile: (clientX: number, clientY: number) => { col: number; row: number } | null;
  /** The sim's live placement rule for the held look at a tile (`SessionHost.placementProbe`);
   *  a click on a rejecting tile is inert, so build mode only ends on a placement that lands. */
  readonly canPlaceAt: CanPlaceAt;
  /** Where a wall segment may stand; with `overUpgradeGround`, on ground a building keeps for its
   *  upgrade too. */
  readonly canPlacePalisadeAt?: (
    gfxIndex: number,
    owner: number,
    col: number,
    row: number,
    overUpgradeGround?: boolean,
  ) => boolean;
  /** Whether `owner`'s wall, gate or wall site already stands on a node. */
  readonly palisadeBuiltAt?: (owner: number, col: number, row: number) => boolean;
  /** Changes whenever the two rules above may answer differently. */
  readonly palisadeAnswersKey?: () => string;
  readonly palisadeGateProbe?: (col: number, row: number) => PalisadeGateProbeView | null;
  readonly palisadeGateSites?: () => GateSites;
  /** Where a road site may be ordered, upgrade ground too with `overUpgradeGround`; absent, the road tool
   *  refuses every node. */
  readonly canPlaceRoadAt?: (col: number, row: number, overUpgradeGround?: boolean) => boolean;
  /** Whether a road or a road site already lies on a node, which a road line passes without ordering. */
  readonly roadBuiltAt?: (col: number, row: number) => boolean;
  /** Changes whenever the two road rules above may answer differently. */
  readonly roadAnswersKey?: () => string;
  /** The seat's own road site on a node, which an Alt line cancels; absent, it cancels none. */
  readonly ownRoadSiteAt?: (col: number, row: number) => number | null;
  /** The stone wall kit in the tool's order; absent or empty, the game offers no such tool. */
  readonly wallKit?: readonly KitPiece[];
  /** `owner`'s wall pieces standing or ordered, which the held piece joins. */
  readonly wallPiecesOf?: (owner: number) => readonly LaidPiece[];
  /** The label of the key that turns the held wall piece, for the strip; null unbound. */
  readonly rotateKey?: () => string | null;
  /** The kit index the stone wall tool holds changed; null once the tool is put down. */
  readonly onPieceHeld?: (index: number | null) => void;
  /** The label of the key that lets a wall or road line over upgrade ground, for the strip; null unbound. */
  readonly upgradeGroundKey?: () => string | null;
  /** The admin channel the admin tool's finished walls, roads and buildings commit through; absent, those
   *  tools lay nothing. */
  readonly enqueueTrusted?: (command: Command) => void;
  /** The rules a click decides on, asked of the sim as it lands; absent, a click decides on the
   *  synchronous rules above. */
  readonly clickAsks?: PlacementClickAsks;
  /** The seat's own tribe, which roads and walls lay for; a building takes its pick's. */
  readonly tribe: number;
  /** The player a placed building, road or wall belongs to. */
  readonly owner: number;
  /** A building placement was called off (Esc, the right button, a beam entry) with nothing placed, or
   *  ended by letting Shift go after a run of placed ones; `paper` is the unspent plan it was to pay
   *  with, for the owner to take back into hand. A wall or gate tool is called off without it: the
   *  player leaves that tool to get back to the map. */
  readonly onCancel?: (paper: Paper | null) => void;
  /** A building, wall, gate or road was taken up for placement. */
  readonly onHold?: () => void;
  /** True while the sim refuses the seat's orders: the seat's own placements then refuse to start, the
   *  admin tool's still hold. */
  readonly refused?: () => boolean;
}

/** Placement mode: pick a building in the window, then one left-click on buildable ground places and
 *  exits the mode, as in the original; with Shift held the building stays held for the next click until
 *  Shift is let go (a named addition). Esc or right-click abandons. The landing click confirms through
 *  the GUI cue; the world itself makes no sound for a new site. The wall tool lays lines (see
 *  {@link LineTool}) and exits after one, or stays armed for the next while Ctrl is held; the gate tool
 *  cuts one gate into a finished run and exits like a building. */
export interface PlacementController {
  isActive(): boolean;
  /** The building being placed, or null when not in placement. */
  activeBuilding(): BuildingPick | null;
  activePalisade(): number | null;
  activePalisadeMode(): PalisadePlacementMode | null;
  activePalisadeOwner(): number | null;
  /** The seat the held road tool lays for; null while it is not held. */
  activeRoadOwner(): number | null;
  /** The held placement is the admin tool's: a finished building, road or wall line. */
  activeStanding(): boolean;
  /** Hold a building for placement; its paper rides the placement command and buys it finished. */
  enter(pick: BuildingPick): void;
  /** Hold a wall or gate row; `owner` and `tribe` override the seat's for an admin standing-wall line. */
  enterPalisade(gfxIndex: number, mode: Exclude<PalisadePlacementMode, 'piece'>, side?: PlacementSide): void;
  /** Hold the stone wall tool: one piece of the kit a click, each joined to the wall's open end. */
  enterWallPieces(): void;
  /** Turn the held wall piece into the next one that fits where it hangs; false outside that tool. */
  rotate(): boolean;
  /** Hold the kit's piece `index` in the stone wall tool; nothing outside that tool. */
  holdPiece(index: number): void;
  /** Hold the road tool: a line of road sites, one per node, for the seat; with `standing`, the admin
   *  tool's line of finished road for that side. */
  enterRoad(standing?: PlacementSide): void;
  cancel(): void;
  /** Drop a started wall line and keep the tool; false when no line was started. */
  stepBack(): boolean;
  /** Shift held: a wall line keeps to the nearest straight run, and a building placed under it stays
   *  held for the next one until Shift is let go. */
  setShift(on: boolean): void;
  /** Alt held: the road tool draws a line that cancels the seat's road sites under it. */
  setErase(on: boolean): void;
  /** Let a held wall or road line run over the ground buildings keep for their upgrades, or skirt it
   *  again; false outside those tools. */
  toggleUpgradeGround(): boolean;
  /** Route a left-click while placing; a rejecting or off-map tile still consumes it, so a mis-click
   *  cannot drop the mode. Returns true when consumed. */
  handleClick(clientX: number, clientY: number, mods?: { readonly keep: boolean }): boolean;
  /** The markers under the cursor: the wall line, or a refused gate span no gate row suits; null outside
   *  the palisade tools. */
  palisadePreview(tile: LineNode | null): readonly LinePreviewNode[] | null;
  /** The road line's plots under the cursor, or with Alt held the cancel line's; null outside the road
   *  tool. */
  roadPreview(tile: LineNode | null): RoadPreview | null;
  /** The gate under the cursor, or null outside the gate tool or off every wall. */
  gatePreview(tile: LineNode | null): GatePreview | null;
  /** The started wall or road line, for the reach wash. */
  activeLine(): ActiveLine | null;
  /** Where the wall or road tool's first click starts a line, for its wash; null outside them or once
   *  started. */
  lineStarts(): LitNodes | null;
  /** The gate tool's lit spans, for its wash; null outside the gate tool. */
  gateSites(): GateSites | null;
  /** Drop the click still waiting on the sim's answer. */
  dispose(): void;
}

interface OpenEnds {
  laid: readonly LaidPiece[];
  ordered: readonly OrderedPiece[];
  open: OpenJoint[];
  /** When the oldest waiting order runs out, on the `performance.now()` clock. */
  until: number;
}

export function createPlacementController(deps: PlacementDeps): PlacementController {
  const { ctx, strip } = deps;

  let building: BuildingPick | null = null;
  let shiftHeld = false;
  /** A building was placed under Shift, so the placement stays held until Shift is let go. */
  let chained = false;
  /** Shift was let go while a click waited on the sim; the run ends once that click is decided. */
  let endChainOnAnswer = false;
  let erase = false;
  /** A wall or road line may take upgrade ground; dropped with the tool. */
  let overUpgradeGround = false;
  let palisade: {
    readonly gfxIndex: number;
    readonly mode: PalisadePlacementMode;
    readonly side: PlacementSide;
    readonly line: LineTool;
  } | null = null;
  let road: (RoadHold & { readonly line: LineTool }) | null = null;
  /** The stone wall tool: the kit index held, and the pieces this hold ordered, which the next one joins
   *  before the sim shows them. */
  let pieces: { held: number; readonly side: PlacementSide; ordered: OrderedPiece[] } | null = null;
  /** The open ends last derived, and the laid and ordered lists they were derived from. */
  let ends: OpenEnds | null = null;
  const kit = deps.wallKit ?? [];
  /** The node the piece ghost was last asked for, which the rotate key turns the piece on. */
  let pieceTile: LineNode | null = null;
  /** The plan last made and what it was made from, so a cursor resting on a node plans once. */
  let planned: {
    readonly key: string;
    readonly ends: OpenEnds;
    readonly plan: PiecePlan | null;
  } | null = null;

  /** The line tool's strip with the upgrade-ground switch's state and key. */
  const withUpgradeGround = (shown: { label: string; hint: string }): { label: string; hint: string } => {
    const { construction } = messages().hud;
    const key = deps.upgradeGroundKey?.() ?? null;
    const label = overUpgradeGround ? `${shown.label}: ${construction.overUpgradeGround}` : shown.label;
    if (key === null) return { label, hint: shown.hint };
    const toggle = overUpgradeGround
      ? construction.skirtUpgradeGroundHint
      : construction.overUpgradeGroundHint;
    return { label, hint: `${shown.hint}, ${formatMessage(toggle, { key })}` };
  };

  const showRoadStrip = (): void => {
    if (road === null) return;
    const copy = messages().hud;
    const { construction } = copy;
    if (erase) {
      const started = roadCancel.anchor() !== null || road.line.anchor() !== null;
      strip.show({
        label: copy.cancelRoadSite,
        hint: started ? construction.cancelRoadLineHint : construction.cancelRoadHint,
      });
      return;
    }
    const hint = road.line.anchor() === null ? construction.placeRoadHint : construction.placeRoadLineHint;
    const label = road.standing ? messages().admin.standingRoad : construction.road;
    strip.show(withUpgradeGround({ label, hint }));
  };

  const showPalisadeStrip = (): void => {
    if (palisade === null) return;
    const copy = messages().hud;
    const hint =
      palisade.mode === 'gate'
        ? copy.construction.placeGateHint
        : palisade.line.anchor() === null
          ? copy.construction.placeWallHint
          : copy.construction.placeWallLineHint;
    const label =
      palisade.mode === 'gate'
        ? copy.gate
        : palisade.mode === 'standingWall'
          ? messages().admin.standingPalisade
          : copy.palisade;
    strip.show(palisade.mode === 'gate' ? { label, hint } : withUpgradeGround({ label, hint }));
  };

  /** The piece the tool holds, as last told to {@link PlacementDeps.onPieceHeld}. */
  let toldHeld: number | null = null;
  const tellHeld = (): void => {
    const held = pieces?.held ?? null;
    if (held === toldHeld) return;
    toldHeld = held;
    deps.onPieceHeld?.(held);
  };

  const showPieceStrip = (): void => {
    tellHeld();
    if (pieces === null) return;
    const { construction, stoneWall } = messages().hud;
    const key = deps.rotateKey?.() ?? null;
    const shape = kit[pieces.held]?.shape ?? 'straight';
    const hint =
      key === null
        ? construction.placeWallPieceHint
        : `${construction.placeWallPieceHint}, ${formatMessage(construction.turnWallPieceHint, { key })}`;
    strip.show({ label: `${stoneWall}: ${construction.wallPiece[shape]}`, hint });
  };

  /** The held piece at `tile`: on the open end near it, or on the node itself with Shift held. */
  const piecePlan = (tile: LineNode): PiecePlan | null => {
    if (pieces === null) return null;
    const laid = deps.wallPiecesOf?.(pieces.side.owner) ?? NO_PIECES;
    const now = performance.now();
    if (ends === null || ends.laid !== laid || ends.ordered !== pieces.ordered || now >= ends.until) {
      const at = (piece: LaidPiece): string => `${piece.col},${piece.row}`;
      const standing = new Set(laid.map(at));
      // An order leaves the list once the world shows its piece, or once the sim had time to refuse it.
      const waiting = pieces.ordered.filter(
        (order) => !standing.has(at(order)) && now - order.orderedAt < ORDER_GRACE_MS,
      );
      if (waiting.length !== pieces.ordered.length) pieces.ordered = waiting;
      ends = {
        laid,
        ordered: pieces.ordered,
        open: openJoints([...laid, ...pieces.ordered]),
        until: Math.min(
          Number.POSITIVE_INFINITY,
          ...waiting.map((order) => order.orderedAt + ORDER_GRACE_MS),
        ),
      };
    }
    const owner = pieces.side.owner;
    const key = `${tile.col},${tile.row},${pieces.held},${shiftHeld},${deps.palisadeAnswersKey?.() ?? ''}`;
    if (planned?.key === key && planned.ends === ends) return planned.plan;
    const plan = { free: shiftHeld, laid: [...laid, ...pieces.ordered] };
    const closed = planPiece(kit, pieces.held, ends.open, tile.col, tile.row, plan);
    // A run that cannot stand whole gives way to the held piece alone.
    const chosen =
      closed?.closing !== undefined && !planFits(closed, owner)
        ? planPiece(kit, pieces.held, ends.open, tile.col, tile.row, { ...plan, close: false })
        : closed;
    planned = { key, ends, plan: chosen };
    return chosen;
  };

  /** Whether every piece `plan` lays may stand where it goes. */
  const planFits = (plan: PiecePlan, owner: number): boolean =>
    (plan.closing ?? [plan]).every(
      (piece) => deps.canPlacePalisadeAt?.(piece.piece.gfxIndex, owner, piece.col, piece.row) === true,
    );

  /** Lay `plan`'s piece, or the whole run that closes the wall once each piece of it may stand. */
  const layPiece = (plan: PiecePlan | null): void => {
    const held = pieces;
    if (held === null || plan === null || !planFits(plan, held.side.owner)) {
      ctx.cue('fail');
      return;
    }
    const run: readonly PlannedPiece[] = plan.closing ?? [plan];
    const orderedAt = performance.now();
    for (const piece of run) {
      deps.enqueue({
        kind: 'placePalisade',
        gfxIndex: piece.piece.gfxIndex,
        x: piece.col,
        y: piece.row,
        ...held.side,
        underConstruction: true,
      });
    }
    held.ordered = [
      ...held.ordered,
      ...run.map((piece) => ({ col: piece.col, row: piece.row, joints: piece.piece.joints, orderedAt })),
    ];
    held.held = pieceAfter(kit, run[run.length - 1]?.index ?? plan.index);
    ctx.cue('confirm');
    showPieceStrip();
  };

  const exitPlacement = (): void => {
    building = null;
    chained = false;
    palisade = null;
    pieces = null;
    pieceTile = null;
    planned = null;
    tellHeld();
    road = null;
    overUpgradeGround = false;
    roadCancel.stepBack();
    strip.clear();
  };

  const wallLine = (gfxIndex: number, standing: boolean, side: PlacementSide): LineTool =>
    createLineTool({
      tool: `palisade:${gfxIndex}`,
      maxEdges: PALISADE_LINE_MAX_EDGES,
      canPlace: (node) =>
        deps.canPlacePalisadeAt?.(gfxIndex, side.owner, node.col, node.row, overUpgradeGround) === true,
      built: (node) => deps.palisadeBuiltAt?.(side.owner, node.col, node.row) === true,
      answersKey: () => `${deps.palisadeAnswersKey?.() ?? ''}:${overUpgradeGround}`,
      commit: (nodes) => {
        for (const node of nodes) {
          const place = {
            kind: 'placePalisade',
            gfxIndex,
            x: node.col,
            y: node.row,
            ...side,
            ...(overUpgradeGround ? { overUpgradeGround } : {}),
          } as const;
          if (standing) deps.enqueueTrusted?.({ ...place, underConstruction: false });
          else deps.enqueue({ ...place, underConstruction: true });
        }
        ctx.cue('confirm');
      },
    });

  const roadLine = ({ side, standing }: RoadHold): LineTool =>
    createLineTool({
      tool: 'road',
      maxEdges: ROAD_LINE_MAX_EDGES,
      canPlace: (node) => deps.canPlaceRoadAt?.(node.col, node.row, overUpgradeGround) === true,
      built: (node) => deps.roadBuiltAt?.(node.col, node.row) === true,
      answersKey: () => `${deps.roadAnswersKey?.() ?? ''}:${overUpgradeGround}`,
      commit: (nodes) => {
        for (const node of nodes) {
          const place = {
            kind: 'placeRoadSite',
            x: node.col,
            y: node.row,
            ...side,
            ...(overUpgradeGround ? { overUpgradeGround } : {}),
          } as const;
          if (standing) deps.enqueueTrusted?.({ ...place, laid: true });
          else deps.enqueue(place);
        }
        ctx.cue('confirm');
      },
    });

  const roadCancel = createRoadCancelLine({
    maxEdges: ROAD_LINE_MAX_EDGES,
    siteAt: (col, row) => deps.ownRoadSiteAt?.(col, row) ?? null,
    cancel: (sites) => {
      for (const site of sites) deps.enqueue({ kind: 'cancelRoadSite', roadSite: site as Entity });
      ctx.cue('confirm');
    },
  });

  /** An Alt click: the cancel line starts where the road line did, when one is started, else here. */
  const clickCancel = (line: LineTool, tile: LineNode | null): void => {
    if (tile === null) {
      ctx.cue('fail');
      return;
    }
    const from = roadCancel.anchor() ?? line.anchor();
    if (!roadCancel.click(from, tile, shiftHeld)) ctx.cue('fail');
    if (from !== null) line.stepBack();
    showRoadStrip();
  };

  /** A node on a lit span stands for that span's centre, so a gate cuts in wherever its run is pointed at;
   *  the live probe there still decides, as a settler may have stepped into the opening since. */
  const gateProbeAt = (tile: LineNode): PalisadeGateProbeView | null => {
    const at = deps.palisadeGateSites?.().centerFor(tile.col, tile.row) ?? tile;
    return deps.palisadeGateProbe?.(at.col, at.row) ?? null;
  };

  /** A span with a gate row previews that gate at its centre; one without shows its refused span. Bare
   *  ground shows nothing. One verdict covers the span: the conversion takes all five walls or none. */
  const gateSpan = (tile: LineNode): LinePreviewNode[] | null => {
    const probe = gateProbeAt(tile);
    if (probe === null || probe.center === null || probe.gfxIndex !== null || probe.span.length === 0) {
      return null;
    }
    return probe.span.map(({ hx, hy }) => ({ col: hx, row: hy, state: 'blocked' }));
  };

  const gateAt = (tile: LineNode): GatePreview | null => {
    const probe = gateProbeAt(tile);
    const centre = probe?.span[Math.floor((probe?.span.length ?? 0) / 2)];
    if (probe === null || probe.center === null || probe.gfxIndex === null || centre === undefined) {
      return null;
    }
    return { col: centre.hx, row: centre.hy, gfxIndex: probe.gfxIndex, ok: probe.canConvert };
  };

  const convert = (probe: PalisadeGateProbeView | null): void => {
    if (probe?.canConvert !== true || probe.center === null || probe.gfxIndex === null) return;
    deps.enqueue({ kind: 'convertPalisadeGate', palisade: probe.center, gfxIndex: probe.gfxIndex });
    ctx.cue('confirm');
    exitPlacement();
  };

  /** One placement click waits on the sim at a time; a click meanwhile, or a changed tool when the answer
   *  lands, drops it, so a click orders once and never after the panel is gone. */
  let deciding = false;
  let disposed = false;
  const decideLater = <T>(answer: Promise<T>, then: (value: T) => void): void => {
    deciding = true;
    const armed = { building, palisade, road, pieces };
    // A host that fails to answer is reported where the answer is cached; the click then places nothing.
    void answer
      .then(
        (value) => {
          const unchanged =
            building === armed.building &&
            palisade === armed.palisade &&
            road === armed.road &&
            pieces === armed.pieces;
          if (!disposed && unchanged) then(value);
        },
        () => undefined,
      )
      .finally(() => {
        deciding = false;
        if (endChainOnAnswer) {
          endChainOnAnswer = false;
          endChain();
        }
      });
  };

  /** `repeat` keeps the building held for the next placement. */
  const placeBuilding = (
    { look, topStage, paper, standing }: BuildingPick,
    tile: LineNode,
    repeat: boolean,
  ): void => {
    const place = { kind: 'placeBuilding', look, x: tile.col, y: tile.row } as const;
    // Past the technology gate the click's probe waived; the sim still holds the ground rule.
    if (standing !== undefined) {
      deps.enqueueTrusted?.({
        ...place,
        owner: standing.owner,
        ...(topStage > 0 ? { stage: topStage } : {}),
        underConstruction: false,
        ignoreTechnology: true,
      });
    } else {
      deps.enqueue({
        ...place,
        owner: deps.owner,
        // The foundation stands at 0% and builders raise it, unless a paper pays for it finished.
        underConstruction: true,
        ...(paper !== null ? { paper } : {}),
      });
    }
    ctx.cue('confirm');
    if (repeat) chained = true;
    else exitPlacement();
  };

  /** Letting Shift go after a run of placed buildings ends the placement as a cancel would, so the
   *  construction window comes back for the next pick. */
  const endChain = (): void => {
    if (!chained) return;
    if (deciding) {
      endChainOnAnswer = true;
      return;
    }
    exitPlacement();
    deps.onCancel?.(null);
  };

  /** A laid wall line ends the tool like a placed building, unless Ctrl draws on from where it ends; the
   *  road tool stays held, since a road is laid in segments. A refused start or a line that would lay
   *  nothing fails. */
  const clickLine = (line: LineTool, tile: LineNode | null, spec: LineClickSpec): void => {
    const starting = line.anchor() === null;
    const laid = line.click(tile, { straight: shiftHeld, chain: spec.keep });
    if (!laid && (!starting || line.anchor() === null)) ctx.cue('fail');
    if (laid && !spec.keep && !spec.holds) exitPlacement();
    else spec.showStrip();
  };

  /** Whether the seat may not take up a placement now, which the GUI cue then says. */
  const refuses = (standing: boolean): boolean => {
    if (standing || deps.refused?.() !== true) return false;
    ctx.cue('fail');
    return true;
  };

  const enter = (pick: BuildingPick): void => {
    if (refuses(pick.standing !== undefined)) return;
    deps.onHold?.();
    building = pick;
    palisade = null;
    pieces = null;
    tellHeld();
    road = null;
    const copy = messages().hud.construction;
    const name = deps.labelByType.get(pick.typeId) ?? `#${pick.typeId}`;
    strip.show({
      label: pick.standing === undefined ? name : formatMessage(messages().admin.standingBuilding, { name }),
      hint: pick.paper === null ? copy.placeHint : copy.placePaperHint,
    });
  };

  const enterPalisade = (
    gfxIndex: number,
    mode: Exclude<PalisadePlacementMode, 'piece'>,
    side?: PlacementSide,
  ): void => {
    if (refuses(mode === 'standingWall')) return;
    deps.onHold?.();
    building = null;
    const held = side ?? { owner: deps.owner, tribe: deps.tribe };
    road = null;
    pieces = null;
    tellHeld();
    overUpgradeGround = false;
    palisade = { gfxIndex, mode, side: held, line: wallLine(gfxIndex, mode === 'standingWall', held) };
    showPalisadeStrip();
  };

  const enterWallPieces = (): void => {
    if (kit.length === 0) return;
    if (refuses(false)) return;
    deps.onHold?.();
    building = null;
    palisade = null;
    road = null;
    overUpgradeGround = false;
    pieces = { held: 0, side: { owner: deps.owner, tribe: deps.tribe }, ordered: [] };
    showPieceStrip();
  };

  const enterRoad = (standing?: PlacementSide): void => {
    if (refuses(standing !== undefined)) return;
    deps.onHold?.();
    building = null;
    palisade = null;
    pieces = null;
    tellHeld();
    const hold: RoadHold = {
      side: standing ?? { owner: deps.owner, tribe: deps.tribe },
      standing: standing !== undefined,
    };
    road = { ...hold, line: roadLine(hold) };
    overUpgradeGround = false;
    roadCancel.stepBack();
    showRoadStrip();
  };

  return {
    isActive: () => building !== null || palisade !== null || road !== null || pieces !== null,
    activeBuilding: () => building,
    activePalisade: () =>
      palisade?.gfxIndex ?? (pieces === null ? null : (kit[pieces.held]?.gfxIndex ?? null)),
    activePalisadeMode: () => palisade?.mode ?? (pieces === null ? null : 'piece'),
    activePalisadeOwner: () => palisade?.side.owner ?? pieces?.side.owner ?? null,
    activeRoadOwner: () => road?.side.owner ?? null,
    activeStanding: () =>
      building?.standing !== undefined || road?.standing === true || palisade?.mode === 'standingWall',
    enter,
    enterPalisade,
    enterWallPieces,
    rotate: (): boolean => {
      if (pieces === null) return false;
      const plan = pieceTile === null ? null : piecePlan(pieceTile);
      pieces.held = nextPiece(kit, plan?.index ?? pieces.held, plan?.joint?.joint ?? null);
      showPieceStrip();
      return true;
    },
    holdPiece: (index: number): void => {
      if (pieces === null || kit[index] === undefined) return;
      pieces.held = index;
      showPieceStrip();
    },
    enterRoad,
    cancel: (): void => {
      if (building === null && palisade === null && road === null && pieces === null) return;
      const cancelled = building;
      exitPlacement();
      if (cancelled !== null && cancelled.standing === undefined) deps.onCancel?.(cancelled.paper);
    },
    stepBack: (): boolean => {
      if (road !== null && (roadCancel.stepBack() || road.line.stepBack())) {
        showRoadStrip();
        return true;
      }
      if (palisade?.line.stepBack() !== true) return false;
      showPalisadeStrip();
      return true;
    },
    setShift: (on): void => {
      shiftHeld = on;
      if (!on) endChain();
    },
    toggleUpgradeGround: (): boolean => {
      if (road === null && (palisade === null || palisade.mode === 'gate')) return false;
      overUpgradeGround = !overUpgradeGround;
      if (road !== null) showRoadStrip();
      else showPalisadeStrip();
      return true;
    },
    setErase: (on): void => {
      if (erase === on) return;
      erase = on;
      // Letting go of Alt drops a started cancel line; the road line under it stays.
      if (!on) roadCancel.stepBack();
      showRoadStrip();
    },
    handleClick: (clientX, clientY, mods): boolean => {
      if (building === null && palisade === null && road === null && pieces === null) return false;
      if (deciding) return true;
      const tile = deps.screenToTile(clientX, clientY);
      const asks = deps.clickAsks;
      const keep = mods?.keep === true;
      if (pieces !== null) {
        if (tile === null) return true;
        const plan = piecePlan(tile);
        if (asks === undefined || plan === null) layPiece(plan);
        else {
          // The answers around the piece as of now, so one ordered a moment ago already counts.
          const ready = asks.palisadeLineReady(plan.piece.gfxIndex, pieces.side.owner, plan, 0);
          // The piece asked about is the one laid, whatever the hand holds by then.
          decideLater(ready, () => layPiece(plan));
        }
        return true;
      }
      if (road !== null && erase) {
        clickCancel(road.line, tile);
        return true;
      }
      if (road !== null) {
        const { line } = road;
        const spec: LineClickSpec = { keep, holds: true, showStrip: showRoadStrip };
        if (asks === undefined || tile === null) clickLine(line, tile, spec);
        else {
          const anchor = line.anchor() ?? tile;
          decideLater(asks.roadLineReady(anchor, ROAD_LINE_MAX_EDGES), () => clickLine(line, tile, spec));
        }
        return true;
      }
      if (palisade !== null) {
        const held = palisade;
        if (held.mode === 'gate') {
          if (tile === null) return true;
          if (asks === undefined) convert(gateProbeAt(tile));
          else decideLater(asks.askPalisadeGate(tile.col, tile.row), convert);
        } else if (asks === undefined || tile === null) {
          clickLine(held.line, tile, { keep, holds: false, showStrip: showPalisadeStrip });
        } else {
          const anchor = held.line.anchor() ?? tile;
          decideLater(
            asks.palisadeLineReady(held.gfxIndex, held.side.owner, anchor, PALISADE_LINE_MAX_EDGES),
            () => clickLine(held.line, tile, { keep, holds: false, showStrip: showPalisadeStrip }),
          );
        }
        return true;
      }
      if (building === null || tile === null) return true;
      const pick = building;
      const waived = techWaived(pick);
      const owner = probeOwner(pick);
      // A plan pays for one house, so its placement ends with it.
      const repeat = shiftHeld && pick.paper === null;
      if (asks === undefined) {
        if (deps.canPlaceAt(pick.look, tile.col, tile.row, waived, owner)) placeBuilding(pick, tile, repeat);
      } else {
        const asked = asks.askPlaceAt(pick.look, tile.col, tile.row, waived, owner);
        decideLater(asked, (ok) => {
          if (ok) placeBuilding(pick, tile, repeat);
        });
      }
      return true;
    },
    palisadePreview: (tile): readonly LinePreviewNode[] | null => {
      if (tile === null || palisade === null) return null;
      return palisade.mode === 'gate' ? gateSpan(tile) : palisade.line.preview(tile, shiftHeld);
    },
    roadPreview: (tile): RoadPreview | null => {
      if (tile === null || road === null) return null;
      if (!erase)
        return {
          nodes: road.line.preview(tile, shiftHeld),
          cancel: false,
          anchored: road.line.anchor() !== null,
        };
      const from = roadCancel.anchor() ?? road.line.anchor();
      return {
        nodes: roadCancel.preview(from ?? tile, tile, shiftHeld),
        cancel: true,
        anchored: from !== null,
      };
    },
    gatePreview: (tile): GatePreview | null => {
      if (pieces !== null) {
        pieceTile = tile;
        const plan = tile === null ? null : piecePlan(tile);
        if (plan === null) return null;
        const ok = planFits(plan, pieces.side.owner);
        const more = plan.closing
          ?.slice(1)
          .map((piece) => ({ col: piece.col, row: piece.row, gfxIndex: piece.piece.gfxIndex }));
        return {
          col: plan.col,
          row: plan.row,
          gfxIndex: plan.piece.gfxIndex,
          ok,
          ...(more === undefined ? {} : { more }),
        };
      }
      return tile === null || palisade?.mode !== 'gate' ? null : gateAt(tile);
    },
    activeLine: () => {
      // A cancel line washes nothing: every node takes it.
      if (road !== null) return erase ? null : road.line.active();
      return palisade !== null && palisade.mode !== 'gate' ? palisade.line.active() : null;
    },
    lineStarts: () => {
      if (road !== null && erase) return null;
      const line = road?.line ?? (palisade !== null && palisade.mode !== 'gate' ? palisade.line : null);
      return line !== null && line.active() === null ? line.starts() : null;
    },
    gateSites: () => (palisade?.mode === 'gate' ? (deps.palisadeGateSites?.() ?? null) : null),
    dispose: (): void => {
      disposed = true;
    },
  };
}
