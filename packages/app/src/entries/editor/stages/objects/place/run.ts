import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroundTable } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT, NO_OWNER } from '@open-northland/editor/model';
import {
  type GroundCover,
  type LandscapeRefusal,
  landscapeRefusals,
  placeLandscapeObjects,
} from '@open-northland/editor/objects';
import type { MapObjectSprite } from '@open-northland/render';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import {
  createLineTool,
  type LineNode,
  type LinePreviewNode,
  type LineTool,
} from '../../../../../view/placement/line-tool.js';
import { PLAIN_TINT } from '../amounts.js';
import type { CatalogueEntry, LandscapeEntry } from '../catalogue-entries.js';
import { textureOf } from '../ghost.js';
import type { ObjectsMap } from '../map.js';
import type { SownMark } from '../marks.js';
import type { Placing } from './place-tool.js';

/** The most steps a run takes from its press: a drag across the view at the scale it opens at. An editor
 *  design value; the game's own wall line, which builders raise, takes twenty. */
const RUN_MOST_STEPS = 64;

/** Whether `entry` is a kind the game builds as a line, one of `linePosts`, which a drag lays as a run. */
export const runsAsLine = (linePosts: ReadonlySet<string>, entry: CatalogueEntry): entry is LandscapeEntry =>
  entry.thing === 'landscape' && linePosts.has(entry.kind.name);

/** What a press of a kind the game builds as a line lays: the placing it read at the press, the game's
 *  line tool started there, and the node the pointer is on. */
export interface Run {
  readonly placing: Placing & { readonly entry: LandscapeEntry };
  readonly line: LineTool;
  /** Why node `at` takes no post of the run, null where it takes one. */
  readonly refusal: (at: LineNode) => string | null;
  to: Tile;
}

export interface RunsDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly grounds: GroundTable;
  /** The landscape graphics the game builds as a line, one post a node. */
  readonly linePosts: ReadonlySet<string>;
  /** The ground cover a post stands over, taking it off its node, as the game clears it under a wall. */
  readonly wallCover: GroundCover;
  readonly map: Pick<ObjectsMap, 'marks' | 'ghost' | 'ownerColour'>;
  /** The words of a landscape object's refusal on a node, as a click there says it. */
  readonly landscapeText: (at: Tile, refusal: LandscapeRefusal | null) => string | null;
  /** The sprite the ghost shows of the kind and level chosen, null while none is drawn. */
  readonly ghostSprite: () => MapObjectSprite | null;
  /** Say what the left button does now. */
  readonly tell: (left: string) => void;
  /** A press that laid nothing says why. */
  readonly refused: (reason: string) => void;
  readonly toast: (text: string) => void;
  /** Run `edit`, the tool's own change of the map, and hand back what it returned. */
  readonly ownEdit: <T>(edit: () => T) => T;
}

/** A drag of a palisade's kind laying a run from the press to the pointer, as the game's wall line routes
 *  it, Shift keeping it straight. */
export interface Runs {
  /** Start a run of `placing` pressed at `at`; null where the node refuses a post, which a press there
   *  answers as a click. */
  start(at: Tile, placing: Placing): Run | null;
  /** The run as it would be laid, `straight` or routed: a ghost on each node a post goes on, red with a
   *  cross on the refused ones, and at its end how many posts it lays and why the red ones take none. */
  draw(laid: Run, straight: boolean): void;
  /** The release lays the run: the posts up to its first refused node, as one undo step, saying what of it
   *  stays unlaid and why; a run that lays nothing says why, as a click there would. Whether it laid. */
  end(laid: Run, straight: boolean): boolean;
  /** Take the run's ghosts off the map. */
  clear(): void;
  dispose(): void;
}

export function createRuns(deps: RunsDeps): Runs {
  const { words, model, scope, map } = deps;
  const { terrain } = scope;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  /** The picture a run's posts show, drawn from the ghost's sprite. */
  let runPicture: { readonly from: MapObjectSprite; readonly picture: SownMark['picture'] } | null = null;
  /** Whether node `at` holds a post of a line kind owned as `owner` is, which a run passes without
   *  laying another, as the game's wall line passes its own walls. */
  const postAt = (at: LineNode, owner: number | null): boolean => {
    if (at.col < 0 || at.row < 0 || at.col >= nodeWidth || at.row >= nodeHeight) return false;
    const node = at.row * nodeWidth + at.col;
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    const stands = terrain.lanes.objectOwner[node] ?? NO_OWNER;
    return name !== undefined && deps.linePosts.has(name) && (stands === NO_OWNER ? null : stands) === owner;
  };
  const start = (at: Tile, placing: Placing): Run | null => {
    const { entry, level, owner } = placing;
    if (!runsAsLine(deps.linePosts, entry)) return null;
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
      placing.refusal ?? deps.landscapeText(node, refusals(node.col, node.row));
    const line = createLineTool({
      tool: 'run',
      maxEdges: RUN_MOST_STEPS,
      canPlace: (node) => refusal(node) === null,
      built: (node) => postAt(node, owner),
      answersKey: () => String(model.generation),
      commit: (nodes) => layRun(runPlacing, nodes),
    });
    line.click(at);
    if (line.anchor() === null) return null;
    return { placing: runPlacing, line, refusal, to: at };
  };
  /** Why the run's first refused node takes no post, null for a run without one. */
  const runRefusal = (laid: Run, path: readonly LinePreviewNode[]): string | null => {
    const first = path.find((node) => node.state === 'blocked');
    return first === undefined ? null : (laid.refusal(first) ?? words.refusals.taken);
  };
  /** The picture of a run's posts: the ghost's sprite on a texture of its own, drawn once per sprite. */
  const postPicture = (): SownMark['picture'] => {
    const drawn = deps.ghostSprite();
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
  const draw = (laid: Run, straight: boolean): void => {
    const path = laid.line.preview(laid.to, straight);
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
    deps.tell(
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
    const step = { name, stage: 'objects' } as const;
    const refusal = deps.ownEdit(() =>
      placeLandscapeObjects(
        model,
        deps.history,
        scope.subMap,
        deps.grounds,
        entry.kind,
        places,
        step,
        deps.wallCover,
      ),
    );
    if (refusal !== null) deps.refused(words.refusals[refusal]);
  };
  const end = (laid: Run, straight: boolean): boolean => {
    const from = laid.line.anchor() ?? laid.to;
    const path = laid.line.preview(laid.to, straight);
    const reason = runRefusal(laid, path);
    const asked = path.filter((node) => node.state !== 'built').length;
    const placed = path.filter((node) => node.state === 'open').length;
    if (laid.line.click(laid.to, { straight })) {
      if (reason !== null) deps.toast(formatMessage(words.runPartial, { placed, asked, reason }));
      return true;
    }
    deps.refused(reason ?? laid.refusal(from) ?? words.refusals.taken);
    return false;
  };
  return {
    start,
    draw,
    end,
    clear: () => map.marks.sowing(null),
    dispose() {
      runPicture?.picture?.texture.destroy(true);
    },
  };
}
