import type { ContentSet } from '@open-northland/data';
import { type CaptureInputs, JournaledCaptures } from '../../../ecs/journaled-captures.js';
import type { Component, Entity, World } from '../../../ecs/world.js';
import type { TerrainGraph } from '../../../nav/terrain/index.js';
import { InteractionCellIndex } from './cell-index.js';

/** Which entities a {@link heldCells} index holds. */
interface CellMembers {
  /** Names the index's cache verifier. */
  readonly name: string;
  /** Every member carries these. */
  readonly components: readonly Component<unknown>[];
  /** The stores a member's standing and its interaction cell are read from. */
  readonly inputs: CaptureInputs;
  holds(world: World, content: ContentSet, e: Entity): boolean;
}

/** One world's index of the members' interaction cells and the captures that keep it. */
class HeldCells {
  readonly index: InteractionCellIndex;
  private readonly captures: JournaledCaptures<true>;

  constructor(
    private readonly world: World,
    readonly content: ContentSet,
    readonly terrain: TerrainGraph,
    private readonly members: CellMembers,
  ) {
    const index = new InteractionCellIndex(world, { content, terrain }, terrain);
    this.index = index;
    this.captures = new JournaledCaptures(
      world,
      members.inputs,
      () => world.canonicalQuery(...members.components),
      {
        capture: (e) => (members.holds(world, content, e) ? true : null),
        apply: (e) => index.add(e),
        withdraw: (e) => index.remove(e),
        clear: () => index.clear(),
      },
    );
  }

  catchUp(): void {
    this.captures.catchUp();
  }

  verify(): string[] {
    this.catchUp();
    const { world, content, terrain, members } = this;
    const fresh = new InteractionCellIndex(
      world,
      { content, terrain },
      terrain,
      world.canonicalQuery(...members.components).filter((e) => members.holds(world, content, e)),
    );
    return this.index.divergence(fresh).map((m) => `${members.name}: ${m}`);
  }
}

/** The reader of a cell index over `members`, kept across ticks per world and caught up at each call from
 *  the journals of {@link CellMembers.inputs}, which must name every member whose cell changed. */
export function heldCells(
  members: CellMembers,
): (world: World, content: ContentSet, terrain: TerrainGraph) => InteractionCellIndex {
  const byWorld = new WeakMap<World, HeldCells>();
  return (world, content, terrain) => {
    let held = byWorld.get(world);
    if (held === undefined || held.content !== content || held.terrain !== terrain) {
      if (held === undefined) {
        world.registerCacheVerifier(members.name, () => byWorld.get(world)?.verify() ?? []);
      }
      held = new HeldCells(world, content, terrain, members);
      byWorld.set(world, held);
    } else {
      held.catchUp();
    }
    return held.index;
  };
}
