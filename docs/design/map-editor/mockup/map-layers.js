// The view layers that work per hex: "Siatka", "Chodzenie i budowa", "Zajęte hexy", and the line
// that says what the hex under the cursor holds. The editor reads all of it from its world; the
// mock derives it from the placeholder ground and from footprints invented per kind of object.

import { playerText } from './data.js';
import { HEX_HALF_H, HEX_HALF_W, nodeWorld } from './map-view.js';
import { KIND } from './objects-data.js';
import { bus, hiddenObject, playerOf, project } from './state.js';

// Below this zoom a hex is a few pixels: the grid and the outlines leave, the colours stay.
export const HEX_FROM_ZOOM = 0.7;
// Marks inside a hex (the slash, the cross) need room.
export const MARKS_FROM_ZOOM = 1;
const WASH = { build: '#9be8a04d', walk: '#f2c14e73', blocked: '#b3261e99' };
const GRID_LINE = '#0000004d';
const RIM = '#fff4d0';
const INK = '#14110c';
const MARK_ARM = 0.4;
export const STATE_WORDS = { build: 'chodzenie i budowa', walk: 'tylko chodzenie', blocked: 'nie do przejścia', water: 'woda, tylko statki' };

// Footprints in half node steps (u, v): `blocks` stops walking, `reserves` only keeps buildings
// away, `stands` is a unit that moves on. A hex (x, y) sits at u = 2x + (y & 1), v = y.
const ONE = [[0, 0]];
const BODY = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [0, -2], [2, 0], [-2, 0]];
const AROUND = [[3, 1], [-3, 1], [3, -1], [-3, -1], [2, 2], [-2, 2], [2, -2], [-2, -2], [1, 3], [-1, 3], [1, -3], [-1, -3]];
const FOOTPRINTS = {
  trees: { blocks: ONE },
  rocks: { blocks: [[0, 0], [1, 1], [-1, 1]] },
  deposits: { blocks: [[0, 0], [2, 0], [1, 1], [-1, 1]] },
  building: { blocks: BODY, reserves: AROUND },
  signpost: { blocks: ONE },
  chest: { blocks: ONE },
  person: { stands: ONE },
  animals: { stands: ONE },
  vehicle: { stands: ONE },
};
const ROLES = ['stands', 'reserves', 'blocks'];

export function setupLayers(view) {
  const terrain = view.terrain;
  let occupied = null;
  for (const topic of ['objects', 'players', 'project']) bus.on(topic, () => (occupied = null));

  const keyOf = (x, y) => y * 4096 + x;

  // Every hex some object takes, with the strongest role there.
  function occupancy() {
    if (occupied !== null) return occupied;
    occupied = new Map();
    for (const object of project.objects) {
      if (hiddenObject(object)) continue;
      const footprint = FOOTPRINTS[object.category === 'owned' ? KIND[object.kind].sub : object.category];
      if (footprint === undefined) continue;
      const u = 2 * object.x + (object.y & 1);
      for (const role of ROLES) {
        for (const [du, dv] of footprint[role] ?? []) {
          const y = object.y + dv;
          const key = keyOf((u + du - (y & 1)) / 2, y);
          if (ROLES.indexOf(occupied.get(key)?.role) < ROLES.indexOf(role)) occupied.set(key, { object, role });
        }
      }
    }
    return occupied;
  }

  // `state`: build, walk, blocked or water. `why` names what decides it when the ground does not.
  function hexAt(x, y) {
    const cell = view.cellAt(nodeWorld(x, y));
    if (cell === null) return null;
    const index = terrain.index(cell.c, cell.r);
    const ground = terrain.kindOf(index);
    const holder = occupancy().get(keyOf(x, y)) ?? null;
    let state = 'build';
    if (holder?.role === 'blocks') state = 'blocked';
    else if (terrain.isWater(index)) state = 'water';
    else if (ground.blocked) state = 'blocked';
    else if (holder?.role === 'reserves' || ground.walkOnly) state = 'walk';
    return { state, ground, holder, road: terrain.road[index] === 1 };
  }

  // The status bar line: what stands on the hex, or its ground, then what it allows.
  function describe(hex) {
    const found = hex === null ? null : hexAt(hex.x, hex.y);
    if (found === null) return '';
    const { state, ground, holder, road } = found;
    let name = road ? `Droga, ${ground.label}` : ground.label;
    if (holder !== null) {
      const owner = holder.object.owner === undefined || holder.object.owner === null ? null : playerOf(holder.object.owner);
      const owned = owner ? `${holder.object.kind}, ${playerText(owner)}` : holder.object.kind;
      name = holder.role === 'reserves' ? `przy: ${owned}` : owned;
    }
    return `${name} · ${STATE_WORDS[state]}`;
  }

  function diamondPath(ctx, x, y, halfW, halfH) {
    ctx.moveTo(x, y - halfH);
    ctx.lineTo(x + halfW, y);
    ctx.lineTo(x, y + halfH);
    ctx.lineTo(x - halfW, y);
    ctx.closePath();
  }

  view.addUnderlay(({ ctx, zoom, width, height }) => {
    const { layers } = view;
    const walk = layers.tint === 'walk';
    if (!walk && !layers.grid && !layers.occupied) return;
    const halfW = HEX_HALF_W * zoom;
    const halfH = HEX_HALF_H * zoom;
    const from = view.toWorld({ x: 0, y: 0 });
    const to = view.toWorld({ x: width, y: height });
    const paths = { build: new Path2D(), walk: new Path2D(), blocked: new Path2D(), grid: new Path2D(), slash: new Path2D(), cross: new Path2D(), blocks: new Path2D(), holds: new Path2D() };
    const fine = zoom >= HEX_FROM_ZOOM;
    // Zoomed out, one block of colour stands for four hexes.
    const step = fine ? 1 : 2;
    const y0 = Math.floor(from.y / HEX_HALF_H / step) * step - step;
    const x0 = Math.floor(from.x / (HEX_HALF_W * 2) / step) * step - step;
    for (let y = y0; y <= to.y / HEX_HALF_H + step; y += step) {
      for (let x = x0; x <= to.x / (HEX_HALF_W * 2) + step; x += step) {
        const hex = hexAt(x, y);
        if (hex === null) continue;
        const at = view.toScreen(nodeWorld(x, y));
        if (walk && hex.state !== 'water') {
          if (fine) diamondPath(paths[hex.state], at.x, at.y, halfW, halfH);
          else paths[hex.state].rect(at.x - halfW * step, at.y - halfH, halfW * step * 2, halfH * step);
        }
        if (!fine) continue;
        if (layers.grid) diamondPath(paths.grid, at.x, at.y, halfW, halfH);
        if (layers.occupied && hex.holder !== null) diamondPath(paths[hex.holder.role === 'blocks' ? 'blocks' : 'holds'], at.x, at.y, halfW - 1.5, halfH - 1.5);
        if (!walk || zoom < MARKS_FROM_ZOOM || hex.state === 'build' || hex.state === 'water') continue;
        const arm = halfW * MARK_ARM;
        const mark = hex.state === 'walk' ? paths.slash : paths.cross;
        mark.moveTo(at.x - arm, at.y + arm * 0.6);
        mark.lineTo(at.x + arm, at.y - arm * 0.6);
        if (hex.state === 'blocked') {
          mark.moveTo(at.x - arm, at.y - arm * 0.6);
          mark.lineTo(at.x + arm, at.y + arm * 0.6);
        }
      }
    }
    for (const state of ['build', 'walk', 'blocked']) {
      ctx.fillStyle = WASH[state];
      ctx.fill(paths[state]);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = GRID_LINE;
    ctx.stroke(paths.grid);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK;
    ctx.stroke(paths.slash);
    ctx.strokeStyle = '#fff';
    ctx.stroke(paths.cross);
    // A solid line blocks the way; a dashed one only takes the hex.
    ctx.fillStyle = '#14110c59';
    ctx.fill(paths.blocks);
    for (const [path, dash] of [[paths.blocks, []], [paths.holds, [4, 3]]]) {
      ctx.setLineDash(dash);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = INK;
      ctx.stroke(path);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = RIM;
      ctx.stroke(path);
    }
    ctx.setLineDash([]);
    // The hex the status bar describes.
    const hover = view.hover?.hex;
    if (!fine || hover === null || hover === undefined) return;
    const at = view.toScreen(nodeWorld(hover.x, hover.y));
    ctx.beginPath();
    diamondPath(ctx, at.x, at.y, halfW, halfH);
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  });

  return { describe };
}
