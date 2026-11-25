// How placed objects look on the mock map and what a click hits. The marks are plain shapes, one
// per category, so a category reads without colour; the real editor draws the game's own sprites.

import { MIN_TARGET_PX } from './map-marks.js';
import { nodeWorld } from './map-view.js';
import { KIND } from './objects-data.js';
import { hiddenObject, playerOf, project } from './state.js';

const INK = '#14110c';
const GOLD = '#ffe9a8';
const NOBODY_COLOUR = '#c9c2b0';
// A mark never shrinks below this half-size, so a forest stays visible on the whole-map view.
const MIN_HALF_PX = 3.5;
const OWN_STAGE_REACH_PX = 7;
const SELECT_RING_GAP_PX = 4;
const CULL_MARGIN_PX = 24;
// Half the size of a mark in map pixels at 100% zoom.
const HALF_SIZE = { trees: 7, rocks: 6, deposits: 7, animals: 6, fish: 7, building: 9, person: 5, vehicle: 8, signpost: 6, chest: 5 };
const FILLS = { trees: '#23401f', rocks: '#8c8a84', animals: '#8a5a34', fish: '#cfe6f2' };

export const shapeOf = (object) => (object.category === 'owned' ? KIND[object.kind].sub : object.category);
export const halfSizeOf = (object, zoom) => HALF_SIZE[shapeOf(object)] * zoom;
const drawnHalf = (object, zoom) => Math.max(halfSizeOf(object, zoom), MIN_HALF_PX);
const colourOf = (object) => {
  if (object.category === 'deposits') return KIND[object.kind].colour;
  // An owned animal looks like a wild one, as its sprite does in the game.
  if (object.category === 'animals') return FILLS.animals;
  if (object.owner !== undefined) return playerOf(object.owner)?.colour ?? NOBODY_COLOUR;
  return FILLS[object.category] ?? NOBODY_COLOUR;
};

function outline(ctx, colour = INK, width = 1.5) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

function polygon(ctx, x, y, points) {
  ctx.beginPath();
  points.forEach(([dx, dy], index) => ctx[index === 0 ? 'moveTo' : 'lineTo'](x + dx, y + dy));
  ctx.closePath();
}

const SHAPES = {
  trees: (ctx, x, y, s) => polygon(ctx, x, y, [[0, -s * 1.5], [s, s * 0.5], [-s, s * 0.5]]),
  rocks: (ctx, x, y, s) => polygon(ctx, x, y, [[-s, s * 0.6], [-s * 0.6, -s * 0.5], [s * 0.2, -s], [s, -s * 0.1], [s * 0.7, s * 0.6]]),
  deposits: (ctx, x, y, s) => polygon(ctx, x, y, [[0, -s], [s, 0], [0, s], [-s, 0]]),
  animals: (ctx, x, y, s) => (ctx.beginPath(), ctx.ellipse(x, y, s * 1.3, s * 0.75, 0, 0, Math.PI * 2)),
  fish: (ctx, x, y, s) => {
    ctx.beginPath();
    ctx.moveTo(x - s * 1.3, y);
    ctx.quadraticCurveTo(x, y - s * 1.2, x + s * 1.3, y);
    ctx.quadraticCurveTo(x, y + s * 1.2, x - s * 1.3, y);
  },
  building: (ctx, x, y, s) => (ctx.beginPath(), ctx.rect(x - s, y - s * 0.8, s * 2, s * 1.6)),
  person: (ctx, x, y, s) => (ctx.beginPath(), ctx.arc(x, y, s, 0, Math.PI * 2)),
  vehicle: (ctx, x, y, s) => polygon(ctx, x, y, [[-s * 1.2, -s * 0.5], [s * 1.2, -s * 0.5], [s * 0.7, s * 0.6], [-s * 0.7, s * 0.6]]),
  signpost: (ctx, x, y, s) => polygon(ctx, x, y, [[-s * 0.25, s], [-s * 0.25, -s], [s, -s * 0.5], [s * 0.25, 0], [s * 0.25, s]]),
  chest: (ctx, x, y, s) => (ctx.beginPath(), ctx.rect(x - s * 1.2, y - s * 0.7, s * 2.4, s * 1.4)),
};

// One mark. `state`: null, 'selected', 'found', 'ghost', 'refused' or 'doomed'.
export function drawMark(ctx, object, x, y, zoom, state = null) {
  const size = Math.max(halfSizeOf(object, zoom), MIN_HALF_PX);
  ctx.globalAlpha = state === 'ghost' || state === 'refused' || state === 'doomed' ? 0.75 : 1;
  SHAPES[shapeOf(object)](ctx, x, y, size);
  ctx.fillStyle = state === 'refused' || state === 'doomed' ? '#b3261e' : colourOf(object);
  ctx.fill();
  outline(ctx, state === 'refused' ? '#fff' : INK);
  ctx.globalAlpha = 1;
  // The ghost carries the owner's colour as a ring. A placed thing shows its owner only through the
  // view layer „Właściciele”, as the real view draws the same sprite for a wild and an owned animal.
  if (object.owner !== undefined && object.owner !== null && state === 'ghost') {
    ctx.beginPath();
    ctx.arc(x, y, size * 1.6, 0, Math.PI * 2);
    outline(ctx, playerOf(object.owner)?.colour ?? NOBODY_COLOUR, 2.5);
  }
  if (state === 'refused' || state === 'doomed') {
    ctx.beginPath();
    ctx.moveTo(x - size, y - size);
    ctx.lineTo(x + size, y + size);
    ctx.moveTo(x - size, y + size);
    ctx.lineTo(x + size, y - size);
    outline(ctx, '#fff', 2);
  }
  if (state === 'selected' || state === 'found') {
    ctx.beginPath();
    ctx.arc(x, y, size * 1.5 + SELECT_RING_GAP_PX, 0, Math.PI * 2);
    outline(ctx, INK, 4);
    outline(ctx, state === 'found' ? '#fff' : GOLD, 2);
  }
}

function amountLabel(ctx, text, x, y) {
  ctx.font = '700 12px "Alegreya Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 8;
  ctx.fillStyle = '#0f1512e6';
  ctx.fillRect(x - width / 2, y - 8, width, 16);
  ctx.fillStyle = '#fff6de';
  ctx.fillText(text, x, y);
}

// `session.selection` and `session.found` are ids; they show only while the Objects stage is open.
export function createObjectsMap(ctx, session) {
  const { view } = ctx;
  const screenOf = (object) => view.toScreen(nodeWorld(object.x, object.y));

  view.addPainter(({ ctx: canvas, zoom, width, height }) => {
    const own = ctx.stage() === 'objects';
    for (const object of project.objects) {
      if (hiddenObject(object)) continue;
      const { x, y } = screenOf(object);
      if (x < -CULL_MARGIN_PX || y < -CULL_MARGIN_PX || x > width + CULL_MARGIN_PX || y > height + CULL_MARGIN_PX) continue;
      const state = !own ? null : session.found === object.id ? 'found' : session.selection.has(object.id) ? 'selected' : session.doomed.has(object.id) ? 'doomed' : null;
      drawMark(canvas, object, x, y, zoom, state);
      if (view.layers.amounts && object.amount !== undefined) amountLabel(canvas, String(object.amount), x, y + Math.max(halfSizeOf(object, zoom), MIN_HALF_PX) + 10);
    }
  });

  // The nearest object under the pointer. From another stage a mark smaller than MIN_TARGET_PX is
  // not a target; inside the Objects stage the pointer may aim at anything it can see.
  function hitAt(point, zoom, anySize = false) {
    let best = null;
    let bestDistance = Infinity;
    for (const object of project.objects) {
      if (hiddenObject(object)) continue;
      const half = drawnHalf(object, zoom);
      if (!anySize && half * 2 < MIN_TARGET_PX) continue;
      const screen = screenOf(object);
      const distance = Math.hypot(screen.x - point.screen.x, screen.y - point.screen.y);
      if (distance <= Math.max(half * 1.3, OWN_STAGE_REACH_PX) && distance < bestDistance) {
        best = object;
        bestDistance = distance;
      }
    }
    return best;
  }

  ctx.marks.addHitTester((point, zoom) => {
    const object = hitAt(point, zoom);
    return object === null ? null : { type: 'object', object, stage: 'objects', name: object.kind };
  });

  const inRect = (rect, filter) => project.objects.filter((object) => {
    if (hiddenObject(object)) return false;
    const { x, y } = screenOf(object);
    return filter(object) && x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1;
  });

  return { hitAt, inRect, screenOf };
}
