import { hexDistanceBetween } from '@open-northland/data';
import { FOG_MODE, type FogMode, MAX_PLAYERS, type SightLimit } from '../../components/index.js';
import { intSqrt } from '../../core/fixed.js';
import { SMALL_INTEGER_SPAN } from '../../core/small-integer.js';
import type { Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { OpenBlocks } from './open-blocks.js';

/** The tri-state visibility values a read returns. Order matters: a higher state shows more, so
 *  "at least explored" is `>= EXPLORED`, and render and minimap key off these exact values. */
export const FOG_STATE = {
  UNEXPLORED: 0,
  EXPLORED: 1,
  VISIBLE: 2,
} as const;

/** The fourth mask byte, a cell a script revealed: {@link FogState.stateAt} returns it as VISIBLE, and
 *  the fog-of-war downgrade lowers VISIBLE bytes alone, so the sight lasts. Raw mask readers (the stamp,
 *  the save digits, the hash) see the byte itself. */
export const REVEALED_BYTE = 3;

/** The number of distinct mask byte values, the stride that keeps one cell's fold contributions apart
 *  from its neighbours'. */
const MASK_BYTE_COUNT = REVEALED_BYTE + 1;

/** Radii below this pack into a per-pass footprint key; a larger one simply stamps undeduplicated. */
const FOOTPRINT_RADIUS_SPAN = 1024;
/** Footprints the stamp memo holds before a pass opening drops them all: a few passes of a crowded map. */
const FOOTPRINT_MEMO_CAP = 1 << 16;

/** The sight cap of a player whose eyes see as far as each their own: no script limits them. */
const NO_SIGHT_LIMIT = -1;

/** Every player its own vision group: the dense player → group table before any alliance. */
function ownGroups(): number[] {
  return Array.from({ length: MAX_PLAYERS }, (_, player) => player);
}

/** The world-metric weights of the vision ellipse in px, from the measured projection pitch
 *  (`nav/world-metric.ts`). Integer, so the ellipse test is exact integer arithmetic. */
const CELL_STEP_PX = 68;
const ROW_STEP_PX = 38;
const NODE_STEP_PX = 34;

/**
 * One player's mask fold: the XOR of every non-UNEXPLORED cell's {@link cellFold}. Boxed so a stamp
 * updates it without a per-cell lookup, and order-independent, so it is a pure function of the mask's
 * bytes however they were written.
 */
export interface FogFold {
  value: number;
}

/** One eye's memoized stamp footprint, and the stamp pass that last saw the eye. */
interface EyeStamp {
  group: number;
  cx: number;
  cy: number;
  radius: number;
  pass: number;
}

/** One cell's contribution to its player's fold. UNEXPLORED contributes nothing, so a freshly allocated
 *  mask folds to 0. The splitmix32 finalizer avalanches the index, or two cells trading states would
 *  cancel out. */
function cellFold(index: number, state: number): number {
  if (state === FOG_STATE.UNEXPLORED) return 0;
  let h = (index * MASK_BYTE_COUNT + state) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Fold `index`'s move from `from` to `to` into `fold`; XOR is its own inverse, so the old contribution
 *  cancels and the new one lands. */
function foldCellChange(fold: FogFold, index: number, from: number, to: number): void {
  fold.value = (fold.value ^ cellFold(index, from) ^ cellFold(index, to)) >>> 0;
}

/**
 * The fog masks, a `Simulation`-owned world resource rather than a component: one lazily allocated
 * `W×H` array of mask bytes ({@link FOG_STATE} or {@link REVEALED_BYTE}) per vision group that ever
 * owned a positioned entity or received a script's reveal. A
 * vision group is one player, or allies the vision system joined ({@link setVisionGroups}), keyed by its
 * lowest member; every player-keyed accessor resolves the player to its group first. `generation` bumps
 * whenever a mask byte or the mode changes, so its readers re-read only when the fog changed.
 */
export class FogState {
  /** Cell-grid dimensions (the half-cell lattice quartered). */
  readonly cellsWide: number;
  readonly cellsHigh: number;
  /** vision group → per-cell mask bytes. Iterate through {@link groupsWithMasks} for any decision or
   *  hash; raw Map order is insertion order, so it is history-dependent. */
  private readonly masks = new Map<number, Uint8Array>();
  /** player → its vision group, held for every member of a shared group, ascending by player; a player
   *  without an entry is its own group. Shared vision is a project rule: the original keeps one
   *  explored bit per player and its display reads the local player's bit alone. */
  private groupOf = new Map<number, number>();
  /** {@link groupOf} as a dense table over the valid players, read on every stamp. */
  private groupIndex: readonly number[] = ownGroups();
  /**
   * vision group → the cell box that may still hold VISIBLE bytes, the union of every stamp rect and
   * restored VISIBLE cell since the last downgrade. The downgrade pass scans only this box, so rebuild
   * cost follows vision coverage rather than map area. Derived bookkeeping, never hashed: the stamp, a
   * timed reveal ({@link showArea}) and the restore are the only writers of VISIBLE and each merges
   * its cells in, and nothing lowers a
   * revealed byte to VISIBLE, so VISIBLE cannot exist outside the box.
   */
  private readonly visibleBounds = new Map<
    number,
    { minC: number; maxC: number; minR: number; maxR: number }
  >();
  /** Bumped by every write that changes a mask byte or the mode; the sim's contested ground and the
   *  render layers key their caches on it, so a missed bump serves a stale read. Never hashed. */
  generation = 0;
  /** The source of {@link viewGeneration}'s marks: bumped per mark, so each mark exceeds every earlier
   *  one. Never hashed. */
  private markCount = 0;
  /** vision group → the mark of its mask's last byte change or allocation. */
  private readonly groupMarks = new Map<number, number>();
  /** The mark of the last change that regroups or drops masks wholesale (a regroup, a reset). */
  private tableMark = 0;
  /** The mode the last completed rebuild ran under; a change forces an off-cadence rebuild. */
  activeMode: FogMode = FOG_MODE.OFF;
  /** Tick of the last rebuild, -1 before the first. */
  lastRebuildTick = -1;
  /** vision group → mask fold, maintained only while a sync digest is on; the masks are far too large
   *  to fold from scratch each tick. */
  private folds: Map<number, FogFold> | null = null;
  /**
   * eye → the footprint of its last stamp that is still fully in its group's mask. Stamps only raise
   * bytes, so re-stamping that footprint writes nothing until something lowers one: every such writer
   * (a downgrade, a reset, a restore) clears the memo. Derived bookkeeping, never hashed or saved.
   */
  private readonly eyeStamps = new Map<Entity, EyeStamp>();
  /** The stamp pass counter {@link EyeStamp.pass} is checked against when pruning eyes that are gone. */
  private stampPass = 0;
  /** Bumped whenever {@link eyeStamps} is dropped wholesale, so a caller replaying only the eyes that
   *  changed can tell the memo still holds every other eye. */
  private eyeMemoEpoch = 0;
  /** Whether the open pass visits only changed eyes, so it must not prune the eyes it did not see. */
  private partialPass = false;
  /** Whether the open stamp pass memoizes footprints (see {@link beginStampPass}). */
  private memoStamps = false;
  /** Per (group, cell, radius) footprint, the {@link footprintEpoch} it was last stamped in: stamps only
   *  raise bytes, so a second eye on a footprint of the open pass writes nothing until the pass closes.
   *  An epoch moves where a set would be cleared, so the table keeps its storage from pass to pass. */
  private readonly passFootprints = new Map<number, number>();
  /** Moves as each stamp pass opens and closes. */
  private footprintEpoch = 0;
  /** vision group → its mask's {@link OpenBlocks}, counted only by a memoizing stamp. Stamps and reveals
   *  only close cells and keep the counts; a writer that can reopen one (a downgrade, a restore, a
   *  regroup, a reset) drops the group's entry instead, and the next memoizing stamp recounts it. */
  private readonly openBlocks = new Map<number, OpenBlocks>();
  /** player → the most nodes a script lets its eyes see, or {@link NO_SIGHT_LIMIT}: the world's sight
   *  limits as the last rebuild took them ({@link takeSightLimits}), so a rebuild's eye stamps and the
   *  eye memo agree. Never saved or hashed: the limits are world state, taken again on the first
   *  rebuild after a restore, before which no eye stamps. */
  private readonly sightCaps: number[] = Array.from({ length: MAX_PLAYERS }, () => NO_SIGHT_LIMIT);

  constructor(terrain: TerrainGraph, world: World) {
    // The terrain graph is the 2W×2H half-cell lattice; cells quarter it (ceil for odd safety).
    this.cellsWide = Math.max(1, Math.ceil(terrain.width / 2));
    this.cellsHigh = Math.max(1, Math.ceil(terrain.height / 2));
    // The may-hold-VISIBLE boxes are incrementally maintained, so the verifier registers here for the
    // fuzz harness's `cachesCoherent` invariant.
    world.registerCacheVerifier('fogVisibleBounds', () => this.verifyVisibleBounds());
    world.registerCacheVerifier('fogEyeStamps', () => this.verifyEyeStamps());
    world.registerCacheVerifier('fogOpenBlocks', () => this.verifyOpenBlocks());
  }

  /** Start maintaining the mask folds, seeded from the masks as they stand: one walk, so a session that
   *  turns the digest on mid-run does not carry an empty fold. Idempotent. */
  startFolding(): void {
    if (this.folds !== null) return;
    this.folds = new Map<number, FogFold>();
    for (const group of this.groupsWithMasks()) {
      const mask = this.masks.get(group);
      if (mask === undefined) continue; // unreachable - groupsWithMasks lists only allocated masks
      const fold = { value: 0 };
      for (let i = 0; i < mask.length; i++) {
        foldCellChange(fold, i, FOG_STATE.UNEXPLORED, mask[i] ?? FOG_STATE.UNEXPLORED);
      }
      this.folds.set(group, fold);
    }
  }

  /** Stop maintaining the folds; a later {@link startFolding} rebuilds them from the masks. */
  stopFolding(): void {
    this.folds = null;
  }

  /** The fold of `group`'s mask to update while writing its cells, or null while no digest folds the
   *  fog. An all-UNEXPLORED mask folds to 0, so a fresh box needs no walk. */
  private foldOfGroup(group: number): FogFold | null {
    if (this.folds === null) return null;
    let fold = this.folds.get(group);
    if (fold === undefined) {
      fold = { value: 0 };
      this.folds.set(group, fold);
    }
    return fold;
  }

  /** Mix the shared-vision table, then the fold of every group's mask, ascending, plus the two cadence
   *  fields, which {@link hashInto} leaves out - the digest is the stricter of the two here. The mask
   *  bytes themselves stay out: they are what the folds stand in for. */
  syncFoldInto(mix: (n: number) => void): void {
    mix(this.activeMode);
    mix(this.lastRebuildTick);
    this.hashGroupsInto(mix);
    for (const group of this.groupsWithMasks()) {
      mix(group);
      mix(this.folds?.get(group)?.value ?? 0);
    }
  }

  /**
   * Adopt `groups` (disjoint, each ascending with two or more valid members) as the shared-vision
   * table; a player in no group is its own. Each new group's mask is the bytewise maximum of its
   * members' old group masks, so allies who join keep everything either explored, and a member who
   * leaves keeps the group's memory. A script's reveal stays revealed in every copy, so a former ally
   * keeps that sight under fog of war too. Returns whether the table changed.
   */
  setVisionGroups(groups: readonly (readonly number[])[]): boolean {
    const table = new Map<number, number>();
    for (const members of groups) for (const member of members) table.set(member, members[0] ?? member);
    const next = new Map([...table].sort(([a], [b]) => a - b));
    if (sameGroupTable(this.groupOf, next)) return false;
    const masks = new Map<number, Uint8Array>();
    const bounds = new Map<number, { minC: number; maxC: number; minR: number; maxR: number }>();
    for (const group of this.groupsWithMasks()) {
      const mask = this.masks.get(group);
      if (mask === undefined) continue; // unreachable - groupsWithMasks lists only allocated masks
      const box = this.visibleBounds.get(group);
      for (const member of this.visionGroupMembers(group)) {
        const key = next.get(member) ?? member;
        const into = masks.get(key);
        if (into === undefined) masks.set(key, mask.slice());
        else for (let i = 0; i < into.length; i++) into[i] = Math.max(into[i] ?? 0, mask[i] ?? 0);
        if (box === undefined) continue;
        const held = bounds.get(key);
        if (held === undefined) bounds.set(key, { ...box });
        else {
          held.minC = Math.min(held.minC, box.minC);
          held.maxC = Math.max(held.maxC, box.maxC);
          held.minR = Math.min(held.minR, box.minR);
          held.maxR = Math.max(held.maxR, box.maxR);
        }
      }
    }
    this.groupOf = next;
    this.groupIndex = ownGroups().map((player) => next.get(player) ?? player);
    this.masks.clear();
    for (const key of [...masks.keys()].sort((a, b) => a - b)) {
      const mask = masks.get(key);
      if (mask !== undefined) this.masks.set(key, mask);
    }
    this.visibleBounds.clear();
    for (const [key, box] of bounds) this.visibleBounds.set(key, box);
    this.forgetEyeStamps();
    this.openBlocks.clear();
    if (this.folds !== null) {
      this.folds = null;
      this.startFolding();
    }
    this.generation++;
    this.tableMark = ++this.markCount;
    return true;
  }

  /** The vision group `player` reads and writes: the lowest member of its shared group, else itself. */
  visionGroupOf(player: number): number {
    return this.groupIndex[player] ?? player;
  }

  /**
   * A counter that moves whenever `player`'s view could have changed: its group's mask bytes, the
   * mask's allocation, or the group table. Unlike {@link generation}, another group's change leaves it
   * be. Never hashed; comparable only for one player, since two players can read the same value.
   */
  viewGeneration(player: number): number {
    return Math.max(this.tableMark, this.groupMarks.get(this.visionGroupOf(player)) ?? 0);
  }

  /** Record that `group`'s mask changed, for {@link viewGeneration}. */
  private markGroup(group: number): void {
    this.groupMarks.set(group, ++this.markCount);
  }

  /** The players sharing `player`'s vision group, ascending; a group nobody joined holds its own
   *  player. */
  visionGroupMembers(player: number): number[] {
    const group = this.visionGroupOf(player);
    const members: number[] = [];
    for (const [member, key] of this.groupOf) if (key === group) members.push(member);
    return members.length === 0 ? [group] : members;
  }

  /** Every shared group as its ascending members, ascending by group - the save's `sharedVision` rows. */
  sharedVisionGroups(): number[][] {
    const groups = new Map<number, number[]>();
    for (const [player, key] of this.groupOf) {
      const members = groups.get(key);
      if (members === undefined) groups.set(key, [player]);
      else members.push(player);
    }
    return [...groups.values()];
  }

  /** The mask of `player`'s group, allocated (all UNEXPLORED) on first use. */
  maskFor(player: number): Uint8Array {
    return this.maskOfGroup(this.visionGroupOf(player));
  }

  private maskOfGroup(group: number): Uint8Array {
    let mask = this.masks.get(group);
    if (mask === undefined) {
      mask = new Uint8Array(this.cellsWide * this.cellsHigh);
      this.masks.set(group, mask);
      this.markGroup(group);
    }
    return mask;
  }

  /** The mask of `player`'s group if it ever saw anything, else undefined (a maskless group sees
   *  nothing). */
  tryMaskFor(player: number): Uint8Array | undefined {
    return this.masks.get(this.visionGroupOf(player));
  }

  /** The vision groups holding a mask, ASCENDING - the canonical iteration order for rebuilds and
   *  hashing. */
  groupsWithMasks(): number[] {
    return [...this.masks.keys()].sort((a, b) => a - b);
  }

  /** Restore seam: adopt a saved mask verbatim under its vision group and rebuild the group's
   *  may-hold-VISIBLE box from its bytes - derived bookkeeping is recomputed, never loaded. */
  restoreMask(group: number, mask: Uint8Array): void {
    const cells = this.cellsWide * this.cellsHigh;
    if (mask.length !== cells) {
      throw new Error(`fog mask for group ${group} holds ${mask.length} bytes, the grid ${cells} cells`);
    }
    const owner = this.visionGroupOf(group);
    if (owner !== group) throw new Error(`fog mask for group ${group}: that player shares group ${owner}`);
    this.masks.set(group, mask);
    this.forgetEyeStamps();
    this.openBlocks.delete(group);
    this.markGroup(group);
    const fold = this.foldOfGroup(group);
    if (fold !== null) fold.value = 0;
    for (let r = 0; r < this.cellsHigh; r++) {
      for (let c = 0; c < this.cellsWide; c++) {
        const index = r * this.cellsWide + c;
        const state = mask[index] ?? FOG_STATE.UNEXPLORED;
        if (fold !== null) foldCellChange(fold, index, FOG_STATE.UNEXPLORED, state);
        if (state === FOG_STATE.VISIBLE) this.mergeGroupBounds(group, c, c, r, r);
      }
    }
    this.generation++;
  }

  /** Drop every mask (fog switched OFF): exploration history resets, the shared-vision table stays,
   *  generation bumps once. */
  reset(): void {
    this.forgetEyeStamps();
    this.openBlocks.clear();
    if (this.masks.size === 0) return;
    this.masks.clear();
    this.visibleBounds.clear();
    this.folds?.clear();
    this.generation++;
    this.tableMark = ++this.markCount;
  }

  /** Open a stamp pass. `memo` (only without fog of war, where no byte falls back) skips an eye whose
   *  footprint is unchanged since its last stamp. A full pass then has {@link endStampPass} forget the
   *  eyes it did not see; a `partial` one visits only changed eyes and keeps every other memo. */
  beginStampPass(memo: boolean, partial = false): void {
    this.memoStamps = memo;
    this.partialPass = memo && partial;
    this.stampPass++;
    this.footprintEpoch++;
    if (this.passFootprints.size >= FOOTPRINT_MEMO_CAP) this.passFootprints.clear();
  }

  /**
   * Stamp `eye`'s sight, `radius` nodes around cell (cx, cy), into its owner's group mask, and merge the
   * touched rect into the group's may-hold-VISIBLE box. Returns whether it raised any byte.
   */
  stampEye(eye: Entity, player: number, cx: number, cy: number, radius: number): boolean {
    if (this.memoStamps && this.eyeStampCovered(eye, player, cx, cy, radius)) return false;
    const group = this.visionGroupOf(player);
    if (
      group >= 0 &&
      group < MAX_PLAYERS &&
      cx >= 0 &&
      cx < this.cellsWide &&
      cy >= 0 &&
      cy < this.cellsHigh &&
      radius >= 0 &&
      radius < FOOTPRINT_RADIUS_SPAN
    ) {
      // Radius leads, so the common short sights keep the key a small integer that no lookup boxes; a
      // key past that range only skips the dedup, as a repeated stamp raises no byte anyway.
      const key = ((radius * MAX_PLAYERS + group) * this.cellsHigh + cy) * this.cellsWide + cx;
      if (key < SMALL_INTEGER_SPAN) {
        if (this.passFootprints.get(key) === this.footprintEpoch) return false;
        this.passFootprints.set(key, this.footprintEpoch);
      }
    }
    return this.stampSight(player, cx, cy, radius);
  }

  /** Take the world's sight limits, ascending by player, for the rebuild in hand. A changed limit drops
   *  every eye's memo, whose footprints hold the radius they were stamped with, so the next stamp pass
   *  visits every eye again. */
  takeSightLimits(limits: readonly SightLimit[]): void {
    let next = 0;
    let changed = false;
    for (let player = 0; player < MAX_PLAYERS; player++) {
      const limit = limits[next];
      let cap = NO_SIGHT_LIMIT;
      if (limit !== undefined && limit.player === player) {
        cap = limit.range;
        next++;
      }
      if (this.sightCaps[player] === cap) continue;
      this.sightCaps[player] = cap;
      changed = true;
    }
    if (changed) this.forgetEyeStamps();
  }

  /** The nodes of sight an eye of `player` with `radius` of its own stamps: at most its limit as the
   *  last rebuild took it. */
  sightOf(player: number, radius: number): number {
    const cap = this.sightCaps[player] ?? NO_SIGHT_LIMIT;
    return cap === NO_SIGHT_LIMIT || cap > radius ? radius : cap;
  }

  /** Stamp `radius` nodes of sight around cell (cx, cy) into `player`'s group mask with no eye behind it,
   *  merging the touched rect into the may-hold-VISIBLE box. Returns whether it raised any byte. Only
   *  raises bytes, so every memoized eye footprint stays covered. */
  stampSight(player: number, cx: number, cy: number, radius: number): boolean {
    const group = this.visionGroupOf(player);
    const mask = this.maskOfGroup(group);
    const rect = stampVision(
      mask,
      this.cellsWide,
      this.cellsHigh,
      cx,
      cy,
      radius,
      this.foldOfGroup(group),
      stampScratch,
      this.memoStamps ? this.openBlocksOf(group, mask) : null,
    );
    if (rect === null) return false;
    this.mergeGroupBounds(group, rect.minC, rect.maxC, rect.minR, rect.maxR);
    if (rect.wrote) this.markGroup(group);
    return rect.wrote;
  }

  /** Close a stamp pass: a memoizing pass over every eye forgets the eyes it did not see (destroyed,
   *  disowned or no longer eyes); a partial pass leaves that to {@link forgetEye}. */
  endStampPass(): void {
    this.footprintEpoch++;
    if (!this.memoStamps || this.partialPass) return;
    // `forEach`, not `for...of`: an entry iterator allocates a pair per eye.
    this.eyeStamps.forEach((stamp, eye, stamps) => {
      if (stamp.pass !== this.stampPass) stamps.delete(eye);
    });
  }

  /** The counter of wholesale memo drops: a memo pass may visit only the eyes that changed while it
   *  reads the same value as at the last memo pass. */
  get eyeMemo(): number {
    return this.eyeMemoEpoch;
  }

  /** Whether `eye`'s memoized footprint is `player`'s group on cell (cx, cy) with `radius`; reads only. */
  holdsEyeStamp(eye: Entity, player: number, cx: number, cy: number, radius: number): boolean {
    const held = this.eyeStamps.get(eye);
    return (
      held !== undefined &&
      held.group === this.visionGroupOf(player) &&
      held.cx === cx &&
      held.cy === cy &&
      held.radius === radius
    );
  }

  /** Visit every entity holding a memoized footprint. */
  forEachMemoizedEye(visit: (eye: Entity) => void): void {
    this.eyeStamps.forEach((_, eye) => {
      visit(eye);
    });
  }

  /** Drop `eye`'s memoized footprint: it is no longer an eye. */
  forgetEye(eye: Entity): void {
    this.eyeStamps.delete(eye);
  }

  private forgetEyeStamps(): void {
    this.eyeStamps.clear();
    this.eyeMemoEpoch++;
  }

  /**
   * Whether `eye` standing on cell (cx, cy) with `radius` nodes of sight is already stamped into its
   * group's mask: the same group, cell and radius as its memoized stamp. Otherwise memoizes this
   * footprint and returns false, and the caller must stamp it now.
   */
  private eyeStampCovered(eye: Entity, player: number, cx: number, cy: number, radius: number): boolean {
    const group = this.visionGroupOf(player);
    const held = this.eyeStamps.get(eye);
    if (held === undefined) {
      this.eyeStamps.set(eye, { group, cx, cy, radius, pass: this.stampPass });
      return false;
    }
    held.pass = this.stampPass;
    if (held.group === group && held.cx === cx && held.cy === cy && held.radius === radius) return true;
    held.group = group;
    held.cx = cx;
    held.cy = cy;
    held.radius = radius;
    return false;
  }

  /** `group`'s {@link OpenBlocks}, counted from `mask` when not held. */
  private openBlocksOf(group: number, mask: Uint8Array): OpenBlocks {
    let blocks = this.openBlocks.get(group);
    if (blocks === undefined) {
      blocks = this.countOpenBlocks(mask);
      this.openBlocks.set(group, blocks);
    }
    return blocks;
  }

  private countOpenBlocks(mask: Uint8Array): OpenBlocks {
    const blocks = new OpenBlocks(this.cellsWide, this.cellsHigh);
    for (let r = 0; r < this.cellsHigh; r++) {
      const base = r * this.cellsWide;
      for (let c = 0; c < this.cellsWide; c++) {
        if (raisable(mask[base + c] ?? FOG_STATE.UNEXPLORED)) blocks.open(c, r);
      }
    }
    return blocks;
  }

  /** Merge a stamp's touched cell rect into `group`'s may-hold-VISIBLE box (see visibleBounds). */
  private mergeGroupBounds(group: number, minC: number, maxC: number, minR: number, maxR: number): void {
    const b = this.visibleBounds.get(group);
    if (b === undefined) {
      this.visibleBounds.set(group, { minC, maxC, minR, maxR });
      return;
    }
    if (minC < b.minC) b.minC = minC;
    if (maxC > b.maxC) b.maxC = maxC;
    if (minR < b.minR) b.minR = minR;
    if (maxR > b.maxR) b.maxR = maxR;
  }

  /**
   * Mark every cell with a node within `range` map points of `point` {@link REVEALED_BYTE} for
   * `player`'s group, so a script's reveal shows like ground an own eye covers and outlasts any
   * fog-of-war downgrade. A range no lattice distance exceeds is the whole grid. The may-hold-VISIBLE
   * box stays untouched: the byte is not VISIBLE, so no downgrade ever needs to find it.
   */
  revealArea(player: number, point: HalfCellNode, range: number): void {
    if (range >= this.wholeGridRange()) {
      this.revealAll(player);
      return;
    }
    this.raiseArea(player, point, range, REVEALED_BYTE);
  }

  /**
   * Raise every cell with a node within `range` map points of `point` to VISIBLE for `player`'s group,
   * as an eye standing there would: the next fog-of-war downgrade lowers it again unless the caller
   * stamps it anew. Returns whether it raised any byte.
   */
  showArea(player: number, point: HalfCellNode, range: number): boolean {
    return this.raiseArea(player, point, range, FOG_STATE.VISIBLE);
  }

  /** The range past which every cell of the grid is within reach of any point. */
  private wholeGridRange(): number {
    return this.cellsWide * 2 + this.cellsHigh * 2;
  }

  /** Write `byte` over the cells of `point`'s `range` hexagon that show less, scanning the cells of the
   *  clamped box and testing a cell's four nodes only while it would rise; whether any byte rose. A
   *  VISIBLE write merges the box into the may-hold-VISIBLE box, so the downgrade finds it. */
  private raiseArea(
    player: number,
    point: HalfCellNode,
    range: number,
    byte: typeof FOG_STATE.VISIBLE | typeof REVEALED_BYTE,
  ): boolean {
    const group = this.visionGroupOf(player);
    const mask = this.maskOfGroup(group);
    const fold = this.foldOfGroup(group);
    const blocks = this.openBlocks.get(group);
    // Clamped first: the box below adds `reach` to a node in int32 shifts.
    const reach = Math.min(range, this.wholeGridRange());
    const everyCell = reach === this.wholeGridRange();
    let changed = false;
    const rLo = Math.max(0, (point.hy - reach) >> 1);
    const rHi = Math.min(this.cellsHigh - 1, (point.hy + reach) >> 1);
    const cLo = Math.max(0, (point.hx - reach) >> 1);
    const cHi = Math.min(this.cellsWide - 1, (point.hx + reach) >> 1);
    if (rLo > rHi || cLo > cHi) return false;
    for (let r = rLo; r <= rHi; r++) {
      for (let c = cLo; c <= cHi; c++) {
        const i = r * this.cellsWide + c;
        const previous = mask[i] ?? FOG_STATE.UNEXPLORED;
        if (previous === REVEALED_BYTE || previous === byte) continue;
        if (!everyCell && !cellWithinRange(point, reach, c, r)) continue;
        mask[i] = byte;
        if (fold !== null) foldCellChange(fold, i, previous, byte);
        if (blocks !== undefined && raisable(previous)) blocks.close(c, r);
        changed = true;
      }
    }
    if (byte === FOG_STATE.VISIBLE) this.mergeGroupBounds(group, cLo, cHi, rLo, rHi);
    if (!changed) return false;
    this.markGroup(group);
    this.generation++;
    return true;
  }

  /** Mark the whole grid {@link REVEALED_BYTE} for `player`'s group (a script's whole-map `ExploreArea`). */
  revealAll(player: number): void {
    const group = this.visionGroupOf(player);
    const mask = this.maskOfGroup(group);
    const fold = this.foldOfGroup(group);
    let changed = false;
    for (let i = 0; i < mask.length; i++) {
      const previous = mask[i] ?? FOG_STATE.UNEXPLORED;
      if (previous === REVEALED_BYTE) continue;
      mask[i] = REVEALED_BYTE;
      if (fold !== null) foldCellChange(fold, i, previous, REVEALED_BYTE);
      changed = true;
    }
    this.openBlocks.get(group)?.closeAll(); // every byte is revealed now, so nothing is raisable
    if (!changed) return;
    this.markGroup(group);
    this.generation++;
  }

  /** Downgrade every VISIBLE byte of vision group `group` to EXPLORED, scanning only the
   *  may-hold-VISIBLE box and then clearing it. Byte-identical to a full-mask scan. Returns whether
   *  it lowered any byte. */
  downgradeVisible(group: number): boolean {
    this.forgetEyeStamps();
    this.openBlocks.delete(group);
    const b = this.visibleBounds.get(group);
    if (b === undefined) return false;
    let lowered = false;
    const mask = this.masks.get(group);
    if (mask !== undefined) {
      const fold = this.foldOfGroup(group);
      for (let r = b.minR; r <= b.maxR; r++) {
        const base = r * this.cellsWide;
        for (let c = b.minC; c <= b.maxC; c++) {
          if (mask[base + c] !== FOG_STATE.VISIBLE) continue;
          mask[base + c] = FOG_STATE.EXPLORED;
          lowered = true;
          if (fold !== null) foldCellChange(fold, base + c, FOG_STATE.VISIBLE, FOG_STATE.EXPLORED);
        }
      }
    }
    this.visibleBounds.delete(group);
    if (lowered) this.markGroup(group);
    return lowered;
  }

  /**
   * Verify the may-hold-VISIBLE boxes against the masks: a VISIBLE byte outside its group's box would
   * silently never downgrade. A `registerCacheVerifier` body, so it runs on checked ticks only, never on
   * the tick path.
   */
  verifyVisibleBounds(): string[] {
    const violations: string[] = [];
    for (const group of this.groupsWithMasks()) {
      const mask = this.masks.get(group);
      if (mask === undefined) continue;
      const b = this.visibleBounds.get(group);
      for (let r = 0; r < this.cellsHigh; r++) {
        for (let c = 0; c < this.cellsWide; c++) {
          if (mask[r * this.cellsWide + c] !== FOG_STATE.VISIBLE) continue;
          if (b === undefined || c < b.minC || c > b.maxC || r < b.minR || r > b.maxR) {
            violations.push(`fog: group ${group} VISIBLE cell (${c}, ${r}) outside its bounds box`);
          }
        }
      }
    }
    return violations;
  }

  /**
   * Verify the eye memo against the masks: re-stamping a memoized footprint into a copy of its group's
   * mask must write nothing, or that eye would silently never reveal again. One copy per group, so a
   * verifier run costs the masks once plus every memoized ellipse.
   */
  verifyEyeStamps(): string[] {
    const violations: string[] = [];
    const copies = new Map<number, Uint8Array>();
    for (const [eye, stamp] of this.eyeStamps) {
      let copy = copies.get(stamp.group);
      if (copy === undefined) {
        copy = this.masks.get(stamp.group)?.slice() ?? new Uint8Array(this.cellsWide * this.cellsHigh);
        copies.set(stamp.group, copy);
      }
      const rect = stampVision(copy, this.cellsWide, this.cellsHigh, stamp.cx, stamp.cy, stamp.radius, null);
      if (rect?.wrote === true) {
        violations.push(
          `fog: eye ${eye} memo at (${stamp.cx}, ${stamp.cy}) is not in group ${stamp.group}'s mask`,
        );
      }
    }
    return violations;
  }

  /** Verify every held {@link OpenBlocks} against a recount of its group's mask: a block counted closed
   *  while a cell in it is raisable would skip a stamp that must write. */
  verifyOpenBlocks(): string[] {
    const violations: string[] = [];
    for (const [group, blocks] of this.openBlocks) {
      const mask = this.masks.get(group);
      if (mask === undefined || !blocks.equals(this.countOpenBlocks(mask))) {
        violations.push(`fog: group ${group} holds stale open blocks`);
      }
    }
    return violations;
  }

  /**
   * Mix this state's canonical bytes into a hash: the shared-vision table, then per vision group
   * ascending the group id and its raw mask bytes. A world that never enabled fog nor shared vision
   * holds neither and contributes nothing, so every pre-fog hash stays byte-identical.
   */
  hashInto(mix: (n: number) => void): void {
    this.hashGroupsInto(mix);
    for (const group of this.groupsWithMasks()) {
      mix(group);
      const mask = this.masks.get(group);
      if (mask === undefined) continue; // unreachable - groupsWithMasks lists only allocated masks
      for (let i = 0; i < mask.length; i++) mix(mask[i] ?? 0);
    }
  }

  /** The shared-vision table's canonical bytes: each (player, group) pair ascending by player. */
  private hashGroupsInto(mix: (n: number) => void): void {
    for (const [player, group] of this.groupOf) {
      mix(player);
      mix(group);
    }
  }

  /** The raw {@link FOG_STATE} of a cell for `player`'s group, a revealed cell reading VISIBLE; out of
   *  grid or maskless reads UNEXPLORED. A RECON map's terrain-known-from-the-start is a view mapping in
   *  `effectiveFogState`, not raw state. */
  stateAt(player: number, cellX: number, cellY: number): number {
    return maskFogState(
      this.masks.get(this.visionGroupOf(player)),
      this.cellsWide,
      this.cellsHigh,
      cellX,
      cellY,
    );
  }
}

function sameGroupTable(a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [player, group] of a) if (b.get(player) !== group) return false;
  return true;
}

/** The raw {@link FOG_STATE} of a cell in one group's mask bytes, a revealed cell reading VISIBLE;
 *  out of grid or maskless reads UNEXPLORED. */
export function maskFogState(
  mask: Uint8Array | undefined,
  cellsWide: number,
  cellsHigh: number,
  cellX: number,
  cellY: number,
): number {
  if (mask === undefined || cellX < 0 || cellY < 0 || cellX >= cellsWide || cellY >= cellsHigh) {
    return FOG_STATE.UNEXPLORED;
  }
  const byte = mask[cellY * cellsWide + cellX] ?? FOG_STATE.UNEXPLORED;
  return byte === REVEALED_BYTE ? FOG_STATE.VISIBLE : byte;
}

/** The largest column offset k with `(68·k)² ≤ remainingSq`, -1 when even the centre column is out:
 *  the ellipse test solved per row, so the stamp visits only the cells it writes. */
function ellipseRowSpan(remainingSq: number): number {
  if (remainingSq < 0) return -1;
  return Math.floor(intSqrt(remainingSq) / CELL_STEP_PX);
}

/** Whether any of cell (c, r)'s four nodes lies within `range` map points of `point`. */
function cellWithinRange(point: HalfCellNode, range: number, c: number, r: number): boolean {
  const hx = c * 2;
  const hy = r * 2;
  return (
    hexDistanceBetween(point.hx, point.hy, hx, hy) <= range ||
    hexDistanceBetween(point.hx, point.hy, hx + 1, hy) <= range ||
    hexDistanceBetween(point.hx, point.hy, hx, hy + 1) <= range ||
    hexDistanceBetween(point.hx, point.hy, hx + 1, hy + 1) <= range
  );
}

/**
 * Write {@link FOG_STATE.VISIBLE} over the world-metric ellipse of `radiusNodes` around cell (cx, cy): a
 * cell (dc, dr) away is inside iff `(68·dc)² + (38·dr)² ≤ (34·R)²`, exact integer math clamped to the grid.
 * Approximation: the per-row stagger's ±half-cell wobble is ignored, a fringe on a soft fog edge.
 * Returns the clamped cell rect the stamp touched and whether it raised any byte, or null when it fell
 * fully off-grid. A `fold` is updated for the cells this stamp actually flips; a cell a script revealed
 * already shows and keeps its byte.
 */
export function stampVision(
  mask: Uint8Array,
  cellsWide: number,
  cellsHigh: number,
  cx: number,
  cy: number,
  radiusNodes: number,
  fold: FogFold | null,
  out: StampRect = { minC: 0, maxC: 0, minR: 0, maxR: 0, wrote: false },
  open: OpenBlocks | null = null,
): StampRect | null {
  const radiusPx = radiusNodes * NODE_STEP_PX;
  const radiusSq = radiusPx * radiusPx;
  const dcMax = Math.floor(radiusPx / CELL_STEP_PX);
  const drMax = Math.floor(radiusPx / ROW_STEP_PX);
  const rLo = Math.max(0, cy - drMax);
  const rHi = Math.min(cellsHigh - 1, cy + drMax);
  const cLo = Math.max(0, cx - dcMax);
  const cHi = Math.min(cellsWide - 1, cx + dcMax);
  if (rLo > rHi || cLo > cHi) return null;
  out.minC = cLo;
  out.maxC = cHi;
  out.minR = rLo;
  out.maxR = rHi;
  out.wrote = false;
  if (open?.closed(cLo, cHi, rLo, rHi) === true) return out;
  let wrote = false;
  for (let r = rLo; r <= rHi; r++) {
    const dyPx = (r - cy) * ROW_STEP_PX;
    const span = ellipseRowSpan(radiusSq - dyPx * dyPx);
    const base = r * cellsWide;
    const rowHi = Math.min(cHi, cx + span);
    for (let c = Math.max(cLo, cx - span); c <= rowHi; c++) {
      const index = base + c;
      const previous = mask[index] ?? FOG_STATE.UNEXPLORED;
      if (!raisable(previous)) continue;
      mask[index] = FOG_STATE.VISIBLE;
      wrote = true;
      if (fold !== null) foldCellChange(fold, index, previous, FOG_STATE.VISIBLE);
      open?.close(c, r);
    }
  }
  out.wrote = wrote;
  return out;
}

/** Whether a stamp raises a cell holding mask byte `byte`: neither in sight nor revealed. */
function raisable(byte: number): boolean {
  return byte !== FOG_STATE.VISIBLE && byte !== REVEALED_BYTE;
}

/** The clamped cell rect a {@link stampVision} touched, and whether it raised any byte. */
export interface StampRect {
  minC: number;
  maxC: number;
  minR: number;
  maxR: number;
  wrote: boolean;
}

/** The rect every live stamp writes into and reads back before the next one. */
const stampScratch: StampRect = { minC: 0, maxC: 0, minR: 0, maxR: 0, wrote: false };
