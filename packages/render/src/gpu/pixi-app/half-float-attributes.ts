import { type Renderer, WebGLRenderer } from 'pixi.js';

/** WebGL 1's `OES_texture_half_float` enum, which Pixi gives a `float16` vertex format's type. */
const HALF_FLOAT_OES = 0x8d61;
const WEBGL2 = 2;

/**
 * Let a `float16x2` or `float16x4` vertex attribute reach WebGL 2. Pixi passes WebGL 1's half-float enum
 * as its type, which WebGL 2's `vertexAttribPointer` refuses, leaving the attribute unset; the context
 * here takes it as WebGL 2's own `HALF_FLOAT`. Pixi sets a pointer once per vertex array, so the cost is
 * nil. Undocumented Pixi behaviour, verified on pixi.js 8.23, re-verify on a bump.
 */
export function acceptHalfFloatAttributes(renderer: Renderer): void {
  if (!(renderer instanceof WebGLRenderer) || renderer.context.webGLVersion !== WEBGL2) return;
  const gl = renderer.gl;
  const pointer = gl.vertexAttribPointer.bind(gl);
  gl.vertexAttribPointer = (index, size, type, normalized, stride, offset) =>
    pointer(index, size, type === HALF_FLOAT_OES ? gl.HALF_FLOAT : type, normalized, stride, offset);
}
