import { type ElevationField, isIndoorSettler, ONE, projectTile } from '@open-northland/render';
import {
  entityById,
  indexesOf,
  type SnapshotIndexSpec,
  TileBuckets,
  type WorldSnapshot,
} from '@open-northland/sim';
import { BitmapText, Container, Graphics, TextStyle } from 'pixi.js';
import { positionOf, type SnapshotEntity } from '../../game/snapshot/index.js';
import {
  CENTRED,
  DROP_PX,
  type LabelledThing,
  layoutLabels,
  type TextSize,
  type ThingLabel,
} from './label-layout.js';
import { drawLabelPlate, LABEL_BACK, LABEL_FONT, LABEL_PX, LIGHT } from './map-label.js';
import type { NodeRange } from './range.js';

/** The components a labelled thing carries one of: what „Podpisy” reads its things from. */
const LABELLED_COMPONENTS = ['Building', 'Settler', 'Vehicle', 'Signpost', 'Chest', 'Stockpile'] as const;

/** The labelled things by where they stand, as ids, so a draw reads only the buckets of its range. */
const LABELLED_THINGS: SnapshotIndexSpec<TileBuckets<number>> = {
  name: 'editor labels',
  reads: { values: ['Position'], presence: LABELLED_COMPONENTS },
  empty: () => new TileBuckets(),
  differs: (held, fresh) => held.differenceFrom(fresh),
  add: (buckets, e) => {
    const at = positionOf(e);
    if (at !== undefined && LABELLED_COMPONENTS.some((name) => e.components[name] !== undefined))
      buckets.set(e.id, e.id, at.x / ONE, at.y / ONE);
  },
  remove: (buckets, e) => {
    buckets.delete(e.id);
  },
};

/** A node's tile coordinates: two nodes a cell either way. */
const NODES_PER_TILE = 2;
/** The plate's edge round an owned thing's label, in screen px. */
const OWNER_EDGE_PX = 1.5;
/** The most label texts whose size is kept; past it the sizes are measured anew. */
const SIZES_KEPT = 2000;

/** A label drawn: its plate and words, in a container of their own. */
interface DrawnLabel {
  readonly container: Container;
  readonly plate: Graphics;
  readonly words: BitmapText;
}

export interface LabelsDeps {
  readonly world: () => WorldSnapshot;
  /** What a thing of the world is labelled; null leaves it unlabelled. */
  readonly labelOf: (thing: SnapshotEntity) => ThingLabel | null;
  readonly ownerColour: (player: number) => number;
  /** The words of a label that stands for several things. */
  readonly counted: () => string;
  readonly elevation: ElevationField;
}

/**
 * „Podpisy”: a label hanging under every building, person, animal, vehicle, signpost, chest and pile of
 * goods of the range, merged and left out as {@link layoutLabels} says, its plate edged in the colour of
 * an owned thing's owner. A draw reads only the things of its range; a thing indoors is not labelled.
 */
export interface LabelsLayer {
  readonly container: Container;
  /** Label the things of `range` at zoom `scale`. */
  draw(range: NodeRange, scale: number): void;
  dispose(): void;
}

export function createLabelsLayer(deps: LabelsDeps): LabelsLayer {
  const container = new Container();
  const style = new TextStyle({ fontFamily: LABEL_FONT, fontSize: LABEL_PX, fill: LIGHT });
  const shown: DrawnLabel[] = [];
  const spare: DrawnLabel[] = [];
  /** The labels hidden since the last draw, by their words, so a label that stays keeps its glyphs. */
  const hidden = new Map<string, DrawnLabel[]>();
  /** Each thing's label in the world last read, and that world. */
  let labelsOf: WorldSnapshot | null = null;
  const labels = new Map<number, ThingLabel | null>();
  const found: number[] = [];

  const labelOf = (snapshot: WorldSnapshot, thing: SnapshotEntity): ThingLabel | null => {
    if (labelsOf !== snapshot) {
      labelsOf = snapshot;
      labels.clear();
    }
    let label = labels.get(thing.id);
    if (label === undefined) {
      label = deps.labelOf(thing);
      labels.set(thing.id, label);
    }
    return label;
  };
  /** The things of `range` with their labels, at their feet. */
  const thingsOf = (range: NodeRange): LabelledThing[] => {
    const snapshot = deps.world();
    // A tile reaches a node past the range's own either way.
    const box = {
      minX: range.x0 / NODES_PER_TILE - 1,
      maxX: range.x1 / NODES_PER_TILE + 1,
      minY: range.y0 / NODES_PER_TILE - 1,
      maxY: range.y1 / NODES_PER_TILE + 1,
    };
    const count = indexesOf(snapshot).get(LABELLED_THINGS).collect(box, found);
    const things: LabelledThing[] = [];
    for (let i = 0; i < count; i++) {
      const thing = entityById(snapshot, found[i] ?? -1);
      const at = thing === undefined ? undefined : positionOf(thing);
      if (thing === undefined || at === undefined || isIndoorSettler(snapshot, thing.components)) continue;
      const label = labelOf(snapshot, thing);
      if (label === null) continue;
      const feet = projectTile(deps.elevation, at.x / ONE, at.y / ONE);
      things.push({ label, x: feet.x, y: feet.y });
    }
    return things;
  };
  const take = (text: string): DrawnLabel => {
    const same = hidden.get(text)?.pop();
    if (same !== undefined) return same;
    const other = spare.pop();
    if (other !== undefined) {
      other.words.text = text;
      return other;
    }
    const made = {
      container: new Container(),
      plate: new Graphics(),
      words: new BitmapText({ text, style }),
    };
    made.words.anchor.set(CENTRED, 0);
    made.words.position.set(0, DROP_PX);
    made.container.addChild(made.plate, made.words);
    container.addChild(made.container);
    return made;
  };
  /** The size of each text's words in screen px, measured once. */
  const sizes = new Map<string, ReturnType<TextSize>>();
  const measure = new BitmapText({ text: '', style });
  const sizeOf: TextSize = (text) => {
    let size = sizes.get(text);
    if (size === undefined) {
      if (sizes.size >= SIZES_KEPT) sizes.clear();
      measure.text = text;
      size = { width: measure.width, height: measure.height };
      sizes.set(text, size);
    }
    return size;
  };

  return {
    container,
    draw(range, scale) {
      for (const label of shown.splice(0)) {
        const text = label.words.text;
        const same = hidden.get(text);
        if (same === undefined) hidden.set(text, [label]);
        else same.push(label);
      }
      for (const placed of layoutLabels(thingsOf(range), scale, sizeOf, deps.counted())) {
        const { label, width, height } = placed;
        const drawn = take(placed.text);
        drawLabelPlate(
          drawn.plate,
          { left: -width * CENTRED, top: DROP_PX, width, height },
          LABEL_BACK,
          null,
        );
        if (label.owner !== null)
          drawn.plate.stroke({ color: deps.ownerColour(label.owner), width: OWNER_EDGE_PX });
        drawn.container.scale.set(1 / scale);
        drawn.container.position.set(placed.x, placed.y);
        drawn.container.visible = true;
        shown.push(drawn);
      }
      for (const left of hidden.values()) {
        for (const label of left) {
          label.container.visible = false;
          spare.push(label);
        }
      }
      hidden.clear();
    },
    dispose: () => {
      container.destroy({ children: true });
      measure.destroy();
      style.destroy();
    },
  };
}
