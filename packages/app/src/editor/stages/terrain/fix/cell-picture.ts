import { transitionRef } from '@open-northland/data/map-format';
import type { EditorTerrain } from '@open-northland/editor/model';
import type { Cell, TransitionVariant } from '@open-northland/editor/terrain';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { type NodeXY, triangleANodes, triangleBNodes } from '@open-northland/render/data';
import type { GroundArt, TriangleArt } from '../../../view/ground-art.js';
import { CELL_CORNERS, cellCorners, cornersOf } from './cell-corners.js';

/** A variant picture's size in CSS px and the room left beside the cell, editor design values: four
 *  pictures to a row of the panel, the cell nearly as wide as its picture and a strip of the cells
 *  above and below it in view. */
export const PICTURE_PX = { width: 88, height: 56 } as const;
const SIDE_MARGIN_PX = 4;
/** The most device px a CSS px of a picture is drawn with. */
const MOST_PIXEL_RATIO = 2;
/** A triangle's clip reaches this far past its edges, in device px, so neighbours meet without a seam. */
const SEAM_PX = 0.6;
/** The cell's outline in a picture, in CSS px: a light line in a dark halo. Editor design values. */
const OUTLINE = { light: '#fff6de', lightPx: 1, ink: '#14110c', inkPx: 2.5 } as const;
/** A picture where a page is missing: the ground in a neutral tone, the corners the variant covers as
 *  light dots. Editor design values. */
const MISSING_GROUND = '#5a5446';
const COVERED_CORNER = '#fff6de';
const CORNER_DOT_PX = 4;

/** A cell spans three node steps across: from the west corner of its A triangle to the east of its B. */
const CELL_SPAN_NODES = 3;
const NODE_STEP_X = halfCellToScreenX(1, 0);
const SCALE = (PICTURE_PX.width - 2 * SIDE_MARGIN_PX) / (CELL_SPAN_NODES * NODE_STEP_X);
/** The cells round the chosen one a picture draws: its row and one either side, two columns either
 *  side, more than a picture shows, which clips them. */
const ROWS_AROUND = 1;
const COLUMNS_AROUND = 2;
const TRIANGLES = ['a', 'b'] as const;
/** A triangle's two layers: their lanes, and where they stand among a cell's layers A1, B1, A2, B2. */
const TRIANGLE_LAYERS = {
  a: [
    { lane: 'transitionsA1', slot: 0 },
    { lane: 'transitionsA2', slot: 2 },
  ],
  b: [
    { lane: 'transitionsB1', slot: 1 },
    { lane: 'transitionsB2', slot: 3 },
  ],
} as const;

/** One look of the chosen cell to draw, on its own canvas: its layers A1, B1, A2, B2, each a variant
 *  or null where it draws none. */
export interface CellPicture {
  readonly canvas: HTMLCanvasElement;
  readonly layers: readonly (TransitionVariant | null)[];
}

export interface CellPictures {
  /**
   * Draws on each canvas the cells round `cell` as `terrain` holds them, flat and unshaded, the cell
   * with the picture's layers and outlined. Resolves once the pages are read and the pictures drawn; a
   * newer call takes over, and the older one draws nothing.
   */
  draw(terrain: EditorTerrain, cell: Cell, pictures: readonly CellPicture[]): Promise<void>;
}

/** A piece of a triangle: what it draws from, `missing` where it names a piece the pages lack, or
 *  null where it names none. */
type Piece = TriangleArt | 'missing' | null;

/** What one triangle of a picture draws, bottom first: its ground and its two layers. */
interface TriangleDraw {
  readonly nodes: readonly NodeXY[];
  readonly pieces: readonly Piece[];
}

const nodesOf = (column: number, row: number, triangle: 'a' | 'b'): readonly NodeXY[] =>
  triangle === 'a' ? triangleANodes(column, row) : triangleBNodes(column, row);

/** A node where the ground lies flat, in world px. */
const flat = ([hx, hy]: NodeXY): readonly [number, number] => [
  halfCellToScreenX(hx, hy),
  halfCellToScreenY(hy),
];

/** The pictures of „Popraw pole” from the map's own pages; without `art`, as under a presentation
 *  pack, each shows the corners its layer 1 covers. */
export function createCellPictures(art: GroundArt | null): CellPictures {
  const pages = new Map<string, Promise<HTMLImageElement | null>>();
  const page = (url: string): Promise<HTMLImageElement | null> => {
    let loading = pages.get(url);
    if (loading === undefined) {
      const image = new Image();
      image.src = url;
      loading = image.decode().then(
        () => image,
        () => null,
      );
      pages.set(url, loading);
    }
    return loading;
  };
  let latest = 0;

  return {
    async draw(terrain, cell, pictures) {
      const call = ++latest;
      const { width, height, names, lanes } = terrain;
      const ratio = Math.min(MOST_PIXEL_RATIO, Math.max(1, window.devicePixelRatio));
      const corners = cellCorners(cell);
      const [ownX, ownY] = flat(corners.topLeft);
      // The picture's middle is the cell's: half a node step east of its vertex and a node row below.
      const left = ownX + NODE_STEP_X / 2 - PICTURE_PX.width / 2 / SCALE;
      const top = ownY + halfCellToScreenY(1) - PICTURE_PX.height / 2 / SCALE;
      const placed = (node: NodeXY): readonly [number, number] => {
        const [x, y] = flat(node);
        return [(x - left) * SCALE * ratio, (y - top) * SCALE * ratio];
      };
      const piece = (found: TriangleArt | undefined): Piece => found ?? 'missing';
      const overlay = (variant: TransitionVariant | null, triangle: 'a' | 'b'): Piece =>
        variant === null ? null : piece(art?.overlay(variant.record, variant.pair, triangle));
      const held = (value: number): TransitionVariant | null => {
        const ref = transitionRef(value);
        const record = ref === undefined ? undefined : names.transitions[ref.record];
        return ref === undefined || record === undefined ? null : { record, pair: ref.pair };
      };
      /** A triangle of a cell with its ground as the map holds it, and `layers`, else the map's. */
      const triangleDraw = (
        column: number,
        row: number,
        triangle: 'a' | 'b',
        layers?: readonly (TransitionVariant | null)[],
      ): TriangleDraw => {
        const index = row * width + column;
        const ground = lanes[triangle === 'a' ? 'groundA' : 'groundB'][index] ?? 0;
        const overlays = TRIANGLE_LAYERS[triangle].map(({ lane, slot }) =>
          layers === undefined ? held(lanes[lane][index] ?? 0) : (layers[slot] ?? null),
        );
        return {
          nodes: nodesOf(column, row, triangle),
          pieces: [
            piece(art?.pattern(names.patterns[ground] ?? '', triangle)),
            ...overlays.map((variant) => overlay(variant, triangle)),
          ],
        };
      };
      const around: TriangleDraw[] = [];
      for (let row = cell.row - ROWS_AROUND; row <= cell.row + ROWS_AROUND; row++) {
        for (let column = cell.column - COLUMNS_AROUND; column <= cell.column + COLUMNS_AROUND; column++) {
          const onMap = column >= 0 && row >= 0 && column < width && row < height;
          if (!onMap || (column === cell.column && row === cell.row)) continue;
          for (const triangle of TRIANGLES) around.push(triangleDraw(column, row, triangle));
        }
      }
      const own = pictures.map(({ layers }) =>
        TRIANGLES.map((triangle) => triangleDraw(cell.column, cell.row, triangle, layers)),
      );
      const urls = new Set(
        [...around, ...own.flat()].flatMap(({ pieces }) =>
          pieces.flatMap((drawn) => (drawn === null || drawn === 'missing' ? [] : [drawn.page])),
        ),
      );
      const images = new Map(
        await Promise.all([...urls].map(async (url) => [url, await page(url)] as const)),
      );
      if (call !== latest) return;

      const deviceWidth = Math.round(PICTURE_PX.width * ratio);
      const deviceHeight = Math.round(PICTURE_PX.height * ratio);
      const background = document.createElement('canvas');
      background.width = deviceWidth;
      background.height = deviceHeight;
      const backdrop = background.getContext('2d');
      if (backdrop === null) return;
      for (const drawn of around) paintTriangle(backdrop, drawn, placed, images);
      const outline = CELL_CORNERS.map((corner) => placed(corners[corner]));
      for (const [at, { canvas, layers }] of pictures.entries()) {
        canvas.width = deviceWidth;
        canvas.height = deviceHeight;
        const context = canvas.getContext('2d');
        if (context === null) continue;
        context.drawImage(background, 0, 0);
        let whole = true;
        for (const drawn of own[at] ?? []) whole = paintTriangle(context, drawn, placed, images) && whole;
        if (!whole) {
          context.fillStyle = COVERED_CORNER;
          const covered = new Set(
            TRIANGLES.flatMap((triangle) => {
              const first = layers[TRIANGLE_LAYERS[triangle][0].slot] ?? null;
              return first === null ? [] : cornersOf(triangle, first.pair);
            }),
          );
          for (const corner of covered) {
            const [x, y] = placed(corners[corner]);
            context.beginPath();
            context.arc(x, y, CORNER_DOT_PX * ratio, 0, 2 * Math.PI);
            context.fill();
          }
        }
        outlineCell(context, outline, ratio);
      }
    },
  };
}

/** Paints a triangle's ground and layers, its nodes `placed` in device px; whether every piece it
 *  names had its page. A triangle without its ground takes a neutral tone. */
function paintTriangle(
  context: CanvasRenderingContext2D,
  { nodes, pieces }: TriangleDraw,
  placed: (node: NodeXY) => readonly [number, number],
  images: ReadonlyMap<string, HTMLImageElement | null>,
): boolean {
  const at = nodes.flatMap(placed);
  let whole = true;
  for (const [layer, drawn] of pieces.entries()) {
    if (drawn === null) continue;
    const image = drawn === 'missing' ? null : (images.get(drawn.page) ?? null);
    if (drawn !== 'missing' && image !== null) {
      texturedTriangle(context, image, drawn.corners, at);
      continue;
    }
    whole = false;
    if (layer > 0) continue;
    clipTriangle(context, at);
    context.fillStyle = MISSING_GROUND;
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
    context.restore();
  }
  return whole;
}

/** Saves the context and clips it to the triangle at `at`, grown by {@link SEAM_PX} round its middle. */
function clipTriangle(context: CanvasRenderingContext2D, at: readonly number[]): void {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0] = at;
  const midX = (x0 + x1 + x2) / 3;
  const midY = (y0 + y1 + y2) / 3;
  context.save();
  context.beginPath();
  for (const [x, y] of [
    [x0, y0],
    [x1, y1],
    [x2, y2],
  ] as const) {
    const reach = Math.hypot(x - midX, y - midY);
    const grow = reach === 0 ? 1 : (reach + SEAM_PX) / reach;
    context.lineTo(midX + (x - midX) * grow, midY + (y - midY) * grow);
  }
  context.closePath();
  context.clip();
}

/** Draws the triangle `corners` of `image`, page px, onto the triangle `at`, device px: the page
 *  mapped by the one affine transform that takes the first onto the second, sampled only inside the
 *  box of `corners`, so the clip's seam shows the triangle's own piece of the page and not the next. */
function texturedTriangle(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  corners: readonly number[],
  at: readonly number[],
): void {
  const [u0 = 0, v0 = 0, u1 = 0, v1 = 0, u2 = 0, v2 = 0] = corners;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0] = at;
  const du1 = u1 - u0;
  const dv1 = v1 - v0;
  const du2 = u2 - u0;
  const dv2 = v2 - v0;
  const det = du1 * dv2 - du2 * dv1;
  if (det === 0) return;
  const a = ((x1 - x0) * dv2 - (x2 - x0) * dv1) / det;
  const b = ((y1 - y0) * dv2 - (y2 - y0) * dv1) / det;
  const c = ((x2 - x0) * du1 - (x1 - x0) * du2) / det;
  const d = ((y2 - y0) * du1 - (y1 - y0) * du2) / det;
  const left = Math.min(u0, u1, u2);
  const top = Math.min(v0, v1, v2);
  const wide = Math.max(u0, u1, u2) - left;
  const tall = Math.max(v0, v1, v2) - top;
  clipTriangle(context, at);
  context.setTransform(a, b, c, d, x0 - a * u0 - c * v0, y0 - b * u0 - d * v0);
  context.drawImage(image, left, top, wide, tall, left, top, wide, tall);
  context.restore();
}

/** The cell's outline through its four corners, device px. */
function outlineCell(
  context: CanvasRenderingContext2D,
  outline: readonly (readonly [number, number])[],
  ratio: number,
): void {
  context.beginPath();
  for (const [x, y] of outline) context.lineTo(x, y);
  context.closePath();
  context.lineJoin = 'round';
  for (const [colour, width] of [
    [OUTLINE.ink, OUTLINE.inkPx],
    [OUTLINE.light, OUTLINE.lightPx],
  ] as const) {
    context.strokeStyle = colour;
    context.lineWidth = width * ratio;
    context.stroke();
  }
}
