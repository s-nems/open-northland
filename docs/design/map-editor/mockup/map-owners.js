// The view layer „Właściciele”: a pennant in the owner's colour, with the owner's number, over
// everything on the map that belongs to a player. A match shows ownership through its own running
// marks (hearts, door signs, a tower's flag); the editor's still world has none of them.

import { nodeWorld } from './map-view.js';
import { halfSizeOf } from './objects-map.js';
import { hiddenObject, playerOf, project } from './state.js';

// Under this zoom a pennant is a small flag without its number.
export const NUMBER_FROM_ZOOM = 0.5;
const INK = '#14110c';
const POLE_PX = 13;
const FLAG_W_PX = 13;
const FLAG_H_PX = 11;
const SMALL_SCALE = 0.55;
const CULL_MARGIN_PX = 24;
const MIN_HALF_PX = 3.5;

function pennant(ctx, x, foot, colour, text) {
  const scale = text === null ? SMALL_SCALE : 1;
  const top = foot - POLE_PX * scale;
  ctx.beginPath();
  ctx.moveTo(x, foot);
  ctx.lineTo(x, top);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(x, top, FLAG_W_PX * scale, FLAG_H_PX * scale);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (text === null) return;
  ctx.font = '700 10px "Alegreya Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  ctx.fillText(text, x + FLAG_W_PX / 2, top + FLAG_H_PX / 2 + 0.5);
}

export function setupOwners(view) {
  view.addPainter(({ ctx, zoom, width, height }) => {
    if (!view.layers.owners) return;
    for (const object of project.objects) {
      const owner = object.owner === undefined || object.owner === null ? undefined : playerOf(object.owner);
      if (owner === undefined || hiddenObject(object)) continue;
      const { x, y } = view.toScreen(nodeWorld(object.x, object.y));
      if (x < -CULL_MARGIN_PX || y < -CULL_MARGIN_PX || x > width + CULL_MARGIN_PX || y > height + CULL_MARGIN_PX) continue;
      pennant(ctx, x, y - Math.max(halfSizeOf(object, zoom), MIN_HALF_PX), owner.colour, zoom >= NUMBER_FROM_ZOOM ? String(owner.n) : null);
    }
  });
}
