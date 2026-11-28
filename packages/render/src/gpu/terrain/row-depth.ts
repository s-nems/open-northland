import { Container, RenderContainer, type Renderer, WebGLRenderer } from 'pixi.js';

/**
 * Ground hides the ground behind it: of two surfaces on one pixel, the one on the later node row is in
 * front, as when the rows are painted one after another. The shaded ground and the roads write that row
 * as depth, read in the vertex shader off the brightness lane's `v` (a cell row's centre) and the lane's
 * height, so no vertex carries more data. Between the passes' gates the depth test keeps the nearer row
 * whatever order the blocks, their page batches and the road layer draw in.
 */

/** Node rows the depth range spreads over: the largest map's rows and the row its triangles reach
 *  below, with room to spare. */
const ROW_DEPTH_ROWS = 4096;

/** The GLSL of a vertex's clip-space depth from its brightness-lane `v` and the lane's rows. */
export const ROW_DEPTH_GLSL = `
  float rowDepth(float laneV, int laneRows) {
    float nodeRow = 2.0 * (laneV * float(laneRows) - 0.5);
    return 1.0 - 2.0 * (nodeRow + 1.0) / ${ROW_DEPTH_ROWS.toFixed(1)};
  }
`;

/** The depth a surface that never hides another draws at: the far end, which the cleared buffer holds. */
export const FAR_DEPTH_GLSL = '1.0';

/**
 * How the passes test depth. A layer drawn over the ground on the same vertices meets its depth exactly,
 * which `LEQUAL` passes. A road lies on its ground's plane through other vertices, so it is pulled
 * toward the viewer by about one pixel's depth slope and a few depth steps, less than any slope that
 * hides it.
 */
export const ROW_DEPTH_TEST = {
  func: 'LEQUAL',
  roadOffsetFactor: -1,
  roadOffsetUnits: -4,
} as const;

/** The depth state a GL context draws a pass in; the gates' GL calls, in a form a test can drive. */
type DepthGl = Pick<
  WebGL2RenderingContext,
  | 'enable'
  | 'disable'
  | 'depthFunc'
  | 'depthMask'
  | 'clearDepth'
  | 'clear'
  | 'polygonOffset'
  | 'DEPTH_TEST'
  | 'LEQUAL'
  | 'DEPTH_BUFFER_BIT'
  | 'POLYGON_OFFSET_FILL'
>;

/** Opens the ground pass: a cleared depth buffer the ground tests and writes. */
export function openGroundDepth(gl: DepthGl): void {
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl[ROW_DEPTH_TEST.func]);
  gl.depthMask(true);
  gl.clearDepth(1);
  gl.clear(gl.DEPTH_BUFFER_BIT);
}

/** Opens the road pass over the ground's depth, which the roads test without writing. */
export function openRoadDepth(gl: DepthGl): void {
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl[ROW_DEPTH_TEST.func]);
  gl.depthMask(false);
  gl.enable(gl.POLYGON_OFFSET_FILL);
  gl.polygonOffset(ROW_DEPTH_TEST.roadOffsetFactor, ROW_DEPTH_TEST.roadOffsetUnits);
}

/** Puts back the closed depth state of Pixi's 2D draws. */
export function closeDepth(gl: DepthGl): void {
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.depthMask(false);
}

/**
 * The ground and the roads each between their depth gates. The gates set raw GL state, which holds
 * across the draws between them because no 2D state of Pixi's enables the depth test or the polygon
 * offset; Pixi never sets the depth function, so each gate sets its own. On another renderer the passes
 * draw in paint order alone.
 */
export class RowDepthPasses {
  readonly ground = new Container();
  readonly roads = new Container();
  /** Drawn over the ground after its pass closes, as the shore waves' lift is: a draw that is not a
   *  row-depth mesh neither tests nor writes the row depth the roads then test against. */
  readonly overGround = new Container();

  constructor(ground: Container, roads: Container) {
    this.ground.addChild(gate(openGroundDepth), ground, gate(closeDepth), this.overGround);
    this.roads.addChild(gate(openRoadDepth), roads, gate(closeDepth));
  }
}

function gate(apply: (gl: DepthGl) => void): RenderContainer {
  return new RenderContainer((renderer: Renderer) => {
    if (!(renderer instanceof WebGLRenderer)) return;
    renderer.renderTarget.ensureDepthStencil();
    apply(renderer.gl);
  });
}
