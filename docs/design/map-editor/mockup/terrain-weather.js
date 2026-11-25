// The "Obszar pogody" tool: rectangles of hexes with rain, snow or sand that a map starts with.
// The view draws the weather at all times; the outlines show only while this tool is chosen.

import { WEATHER_KINDS } from './data.js';
import { HEX_HALF_H, HEX_HALF_W, worldNode } from './map-view.js';
import { mulberry } from './placeholder-terrain.js';

const MIN_SIDE_HEXES = 2;
const EDGE_REACH_PX = 7;
const HANDLE_PX = 4;
const GOLD = '#ffe9a8';
const INK = '#14110c';
// Drawn particles per 1000 square pixels of an area at full density, and their cap per area.
const PARTICLES_PER_KPX = 3;
const MAX_PARTICLES = 900;
const SIDES = ['x0', 'y0', 'x1', 'y1'];

export const weatherKind = (id) => WEATHER_KINDS.find((kind) => kind.id === id);
export const describeArea = (area) => `${weatherKind(area.kind).label} ${area.density} · ${area.x0}, ${area.y0} do ${area.x1}, ${area.y1}`;

export function createWeather({ view, tool, record, onChange }) {
  const terrain = view.terrain;
  const weather = { selected: null, interaction: { cursor: 'crosshair', down, move, up, cancel, draw }, select, remove, applyOptions, reset: () => (weather.selected = null) };
  let drag = null;

  // An area's screen box. A hex column is one node step wide, a row one node step tall.
  const corner = (x, y) => view.toScreen({ x: x * HEX_HALF_W * 2, y: y * HEX_HALF_H });
  const boxOf = (area) => {
    const a = corner(area.x0, area.y0);
    const b = corner(area.x1, area.y1);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  };
  const areaOf = (id) => terrain.weather.find((area) => area.id === id) ?? null;
  const inside = (box, screen, slack = 0) => screen.x >= box.x - slack && screen.x <= box.x + box.w + slack && screen.y >= box.y - slack && screen.y <= box.y + box.h + slack;

  function edgeAt(area, screen) {
    const box = boxOf(area);
    if (!inside(box, screen, EDGE_REACH_PX)) return null;
    const distances = [screen.x - box.x, screen.y - box.y, box.x + box.w - screen.x, box.y + box.h - screen.y].map(Math.abs);
    const nearest = distances.indexOf(Math.min(...distances));
    return distances[nearest] <= EDGE_REACH_PX ? SIDES[nearest] : null;
  }

  function select(id) {
    weather.selected = id;
    const area = areaOf(id);
    if (area !== null) Object.assign(tool, { weatherKind: area.kind, density: area.density });
    onChange();
    view.invalidate();
  }

  function down(point) {
    const chosen = areaOf(weather.selected);
    const side = chosen === null ? null : edgeAt(chosen, point.screen);
    if (side !== null) {
      drag = { type: 'edge', side, area: chosen, before: { ...chosen }, commit: record('zmiana obszaru pogody') };
      return;
    }
    const hit = terrain.weather.findLast((area) => inside(boxOf(area), point.screen));
    if (hit !== undefined) return select(hit.id);
    drag = { type: 'new', from: worldNode(point.world), to: worldNode(point.world) };
  }

  function move(point) {
    if (drag === null) {
      const chosen = areaOf(weather.selected);
      const side = chosen === null ? null : edgeAt(chosen, point.screen);
      const cursor = side === null ? 'crosshair' : side.startsWith('x') ? 'ew-resize' : 'ns-resize';
      if (cursor !== weather.interaction.cursor) {
        weather.interaction.cursor = cursor;
        view.setInteraction(weather.interaction);
      }
      return;
    }
    const node = worldNode(point.world);
    if (drag.type === 'new') drag.to = node;
    else {
      const value = node[drag.side[0]];
      const low = drag.side.endsWith('0');
      const other = drag.area[`${drag.side[0]}${low ? 1 : 0}`];
      drag.area[drag.side] = low ? Math.min(value, other - MIN_SIDE_HEXES) : Math.max(value, other + MIN_SIDE_HEXES);
      onChange();
    }
  }

  function up() {
    if (drag === null) return;
    const done = drag;
    drag = null;
    if (done.type === 'edge') return void done.commit();
    const area = { x0: Math.min(done.from.x, done.to.x), y0: Math.min(done.from.y, done.to.y), x1: Math.max(done.from.x, done.to.x), y1: Math.max(done.from.y, done.to.y) };
    if (area.x1 - area.x0 < MIN_SIDE_HEXES || area.y1 - area.y0 < MIN_SIDE_HEXES) return select(null);
    const commit = record(`obszar pogody (${weatherKind(tool.weatherKind).label})`);
    const id = Math.max(0, ...terrain.weather.map((other) => other.id)) + 1;
    terrain.weather.push({ id, kind: tool.weatherKind, density: tool.density, ...area });
    commit();
    select(id);
  }

  // Esc and the right button step back once: out of a drag first, then out of the selection.
  function cancel() {
    if (drag !== null) {
      if (drag.type === 'edge') {
        Object.assign(drag.area, drag.before);
        drag.commit();
      }
      drag = null;
      onChange();
      return true;
    }
    if (weather.selected === null) return false;
    select(null);
    return true;
  }

  function remove(id) {
    const commit = record('usunięcie obszaru pogody');
    terrain.weather = terrain.weather.filter((area) => area.id !== id);
    commit();
    select(weather.selected === id ? null : weather.selected);
  }

  // The kind and the density belong to the selected area; with none selected, to the next one.
  function applyOptions() {
    const area = areaOf(weather.selected);
    if (area === null || (area.kind === tool.weatherKind && area.density === tool.density)) return;
    const commit = record('zmiana obszaru pogody');
    Object.assign(area, { kind: tool.weatherKind, density: tool.density });
    commit();
    onChange();
    view.invalidate();
  }

  function frame(ctx, box, chosen) {
    ctx.setLineDash(chosen ? [] : [7, 4]);
    ctx.lineWidth = chosen ? 4.5 : 3.5;
    ctx.strokeStyle = INK;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.lineWidth = chosen ? 2.5 : 1.5;
    ctx.strokeStyle = chosen ? GOLD : '#fff';
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.setLineDash([]);
  }

  function draw({ ctx }) {
    for (const area of terrain.weather) {
      const chosen = area.id === weather.selected;
      const box = boxOf(area);
      frame(ctx, box, chosen);
      ctx.font = '700 12.5px "Alegreya Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const text = `${weatherKind(area.kind).label} ${area.density}`;
      ctx.fillStyle = '#3a2c10f0';
      ctx.fillRect(box.x, box.y - 19, ctx.measureText(text).width + 12, 19);
      ctx.fillStyle = '#fff6de';
      ctx.fillText(text, box.x + 6, box.y - 3);
      if (!chosen) continue;
      // The edges of the selected area drag.
      ctx.fillStyle = GOLD;
      for (const [x, y] of [[box.x + box.w / 2, box.y], [box.x + box.w / 2, box.y + box.h], [box.x, box.y + box.h / 2], [box.x + box.w, box.y + box.h / 2]]) ctx.fillRect(x - HANDLE_PX, y - HANDLE_PX, HANDLE_PX * 2, HANDLE_PX * 2);
    }
    if (drag?.type !== 'new') return;
    const a = corner(Math.min(drag.from.x, drag.to.x), Math.min(drag.from.y, drag.to.y));
    const b = corner(Math.max(drag.from.x, drag.to.x), Math.max(drag.from.y, drag.to.y));
    frame(ctx, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, true);
  }

  // The weather itself, on every stage: still streaks, flakes and grains stand in for the game's effect.
  view.addUnderlay(({ ctx, width, height }) => {
    for (const area of terrain.weather) {
      const box = boxOf(area);
      if (box.x > width || box.y > height || box.x + box.w < 0 || box.y + box.h < 0) continue;
      const random = mulberry(area.id);
      const count = Math.min(MAX_PARTICLES, Math.round((((box.w * box.h) / 1000) * PARTICLES_PER_KPX * area.density) / 100));
      ctx.strokeStyle = ctx.fillStyle = weatherKind(area.kind).colour;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let particle = 0; particle < count; particle++) {
        const x = box.x + random() * box.w;
        const y = box.y + random() * box.h;
        if (area.kind === 'snow') ctx.rect(x, y, 2, 2);
        else {
          ctx.moveTo(x, y);
          ctx.lineTo(x + (area.kind === 'rain' ? -3 : 7), y + (area.kind === 'rain' ? 8 : 1));
        }
      }
      if (area.kind === 'snow') ctx.fill();
      else ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });

  return weather;
}
