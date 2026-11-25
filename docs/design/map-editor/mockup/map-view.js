// The mock map view: a staggered raster like the game's (cell width to row step as 68 to 38), with a
// camera, layers and a minimap. Stages plug in an "interaction" (what the left button does) and
// painters (what is drawn above the terrain). The real editor draws through the game's renderer.

import { TINTS, TINT_NEUTRAL } from './data.js';
import { MAX_HEIGHT, createTerrain, fromNode, toNode } from './placeholder-terrain.js';

export const CELL_W = 34;
export const ROW_STEP = 19;
const HALF_W = CELL_W / 2;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const BUTTON_ZOOM_FACTOR = 1.25;
const WHEEL_ZOOM_RATE = 0.0015;
const SMALL_CELL_PX = 5;
const FULL_ZOOM = 1;
const ROAD_SHARE = 0.8;
const ROAD_COLOUR = '#a3875e';
const ROAD_EDGE = '#3a2c10';
const NUMBERS_MIN_ZOOM = 1.5;
const SEAM_OVERDRAW_PX = 0.4;
const SHADE_BASE = 0.8;
const SHADE_PER_LEVEL = 0.045;
const MIDDLE_BUTTON = 1;
const RIGHT_BUTTON = 2;
const MINIMAP_VIEW_COLOUR = '#fff6de';
const MINIMAP_RATIO = ROW_STEP / CELL_W;

// A hex is a node of the half-cell lattice. As in the game's projection, an odd node row sits half a
// node step further right, so the nodes' diamonds (half a cell wide and tall) tile the map.
export const HEX_HALF_W = HALF_W / 2;
export const HEX_HALF_H = ROW_STEP / 2;
export const nodeWorld = (x, y) => ({ x: (x + (y & 1) / 2) * HALF_W, y: y * HEX_HALF_H });
export function worldNode(world) {
  const y = Math.round(world.y / HEX_HALF_H);
  return { x: Math.round(world.x / HALF_W - (y & 1) / 2), y };
}
export const cellWorld = (c, r) => ({ x: c * CELL_W + (r & 1) * HALF_W, y: r * ROW_STEP });

// `onCursor` hears the hex under the pointer, or null outside the map.
export function createMapView({ canvas, minimap, kinds, onCursor, onZoom }) {
  const ctx = canvas.getContext('2d');
  const miniCtx = minimap.getContext('2d');
  const terrain = createTerrain(kinds);
  const camera = { x: 0, y: 0, zoom: 1 };
  const layers = { grid: false, occupied: false, owners: false, heights: false, amounts: false, tint: null, flat: false };
  const painters = [];
  const underlays = [];
  const tinted = new Map();
  const shades = kinds.map((kind) => Array.from({ length: MAX_HEIGHT + 1 }, (_, level) => shade(kind.colour, SHADE_BASE + level * SHADE_PER_LEVEL)));
  const flat = kinds.map((kind) => kind.colour);
  let interaction = null;
  let pan = null;
  let spaceHeld = false;
  let frame = 0;
  let miniImage = null;

  const view = {
    terrain,
    camera,
    layers,
    kinds,
    hover: null,
    setInteraction(next) {
      interaction?.leave?.();
      interaction = next;
      canvas.style.cursor = next?.cursor ?? 'default';
      invalidate();
    },
    addPainter: (painter) => painters.push(painter),
    // Drawn straight above the ground, under the marks of every stage.
    addUnderlay: (painter) => underlays.push(painter),
    invalidate,
    terrainChanged() {
      miniImage = null;
      invalidate();
    },
    toScreen: (world) => ({
      x: (world.x - camera.x) * camera.zoom + canvas.clientWidth / 2,
      y: (world.y - camera.y) * camera.zoom + canvas.clientHeight / 2,
    }),
    toWorld,
    cellAt,
    centreOn(world) {
      camera.x = world.x;
      camera.y = world.y;
      invalidate();
    },
    fit() {
      const width = terrain.size * CELL_W;
      const height = terrain.size * ROW_STEP;
      camera.x = width / 2;
      camera.y = height / 2;
      setZoom(Math.min(canvas.clientWidth / width, canvas.clientHeight / height) * 1.6);
    },
    zoomStep: (direction) => stepZoom(camera.zoom * BUTTON_ZOOM_FACTOR ** direction),
    zoomFull: () => setZoom(FULL_ZOOM),
    panBy(dx, dy) {
      camera.x += dx / camera.zoom;
      camera.y += dy / camera.zoom;
      invalidate();
    },
    setSpace(held) {
      spaceHeld = held;
      canvas.style.cursor = held ? 'grab' : (interaction?.cursor ?? 'default');
    },
    cancel: () => interaction?.cancel?.() ?? false,
  };

  function setZoom(zoom) {
    camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    onZoom(Math.round(camera.zoom * 100));
    invalidate();
  }

  // A step that crosses 100% stops at it.
  function stepZoom(zoom) {
    setZoom((camera.zoom - FULL_ZOOM) * (zoom - FULL_ZOOM) < 0 ? FULL_ZOOM : zoom);
  }

  // The ground colour of a cell under its tint: the game multiplies the lit ground by the palette
  // entry, with 128 as the neutral channel.
  function fillOf(index) {
    const kind = terrain.ground[index];
    const base = layers.flat ? flat[kind] : shades[kind][terrain.isWater(index) ? 3 : terrain.height[index]];
    const tint = terrain.tint[index];
    if (tint === 0 || layers.flat) return base;
    const key = `${base}${tint}`;
    if (!tinted.has(key)) tinted.set(key, multiply(base, TINTS[tint]));
    return tinted.get(key);
  }

  function toWorld(screen) {
    return {
      x: (screen.x - canvas.clientWidth / 2) / camera.zoom + camera.x,
      y: (screen.y - canvas.clientHeight / 2) / camera.zoom + camera.y,
    };
  }

  // The nearest cell centre in the diamond metric, or null outside the map.
  function cellAt(world) {
    const row = Math.round(world.y / ROW_STEP);
    let best = null;
    let bestDistance = Infinity;
    for (let r = row - 1; r <= row + 1; r++) {
      const c = Math.round((world.x - (r & 1) * HALF_W) / CELL_W);
      const centre = cellWorld(c, r);
      const distance = Math.abs(world.x - centre.x) / HALF_W + Math.abs(world.y - centre.y) / ROW_STEP;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { c, r };
      }
    }
    return terrain.inside(best.c, best.r) ? best : null;
  }

  function pointOf(event) {
    const screen = { x: event.offsetX, y: event.offsetY };
    const world = toWorld(screen);
    const cell = cellAt(world);
    return { screen, world, cell, node: cell === null ? null : toNode(cell.c, cell.r), hex: cell === null ? null : worldNode(world), event };
  }

  function invalidate() {
    if (frame === 0) frame = requestAnimationFrame(draw);
  }

  function draw() {
    frame = 0;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = window.devicePixelRatio;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (terrain.size === 0) return;
    const zoom = camera.zoom;
    const halfW = HALF_W * zoom;
    const halfH = ROW_STEP * zoom;
    const topLeft = toWorld({ x: 0, y: 0 });
    const bottomRight = toWorld({ x: width, y: height });
    const r0 = Math.max(0, Math.floor(topLeft.y / ROW_STEP) - 1);
    const r1 = Math.min(terrain.size - 1, Math.ceil(bottomRight.y / ROW_STEP) + 1);
    const c0 = Math.max(0, Math.floor(topLeft.x / CELL_W) - 1);
    const c1 = Math.min(terrain.size - 1, Math.ceil(bottomRight.x / CELL_W) + 1);
    const small = halfW < SMALL_CELL_PX;
    const extra = layers.heights || layers.flat;
    for (let pass = 0; pass < (extra ? 2 : 1); pass++) {
      for (let r = r0; r <= r1; r++) {
        const y = (r * ROW_STEP - camera.y) * zoom + height / 2;
        for (let c = c0; c <= c1; c++) {
          const x = (c * CELL_W + (r & 1) * HALF_W - camera.x) * zoom + width / 2;
          const index = terrain.index(c, r);
          if (pass === 0) {
            ctx.fillStyle = fillOf(index);
            if (small) ctx.fillRect(x - halfW, y - halfH / 2, halfW * 2 + 0.6, halfH + 0.6);
            else diamond(x, y, halfW + SEAM_OVERDRAW_PX, halfH + SEAM_OVERDRAW_PX, true);
            if (terrain.road[index] === 1) drawRoad(x, y, halfW * ROAD_SHARE, halfH * ROAD_SHARE);
          } else drawCellMarks(index, x, y, halfW, halfH);
        }
      }
    }
    const api = { ctx, view, zoom, width, height };
    for (const painter of underlays) painter(api);
    for (const painter of painters) painter(api);
    interaction?.draw?.(api);
    drawMinimap();
  }

  function diamond(x, y, halfW, halfH, fill) {
    ctx.beginPath();
    ctx.moveTo(x, y - halfH);
    ctx.lineTo(x + halfW, y);
    ctx.lineTo(x, y + halfH);
    ctx.lineTo(x - halfW, y);
    ctx.closePath();
    if (fill) ctx.fill();
    else ctx.stroke();
  }

  function drawRoad(x, y, halfW, halfH) {
    ctx.fillStyle = ROAD_COLOUR;
    diamond(x, y, halfW, halfH, true);
    ctx.strokeStyle = ROAD_EDGE;
    ctx.lineWidth = 1;
    diamond(x, y, halfW, halfH, false);
  }

  function drawCellMarks(index, x, y, halfW, halfH) {
    if (layers.heights && !terrain.isWater(index)) {
      const level = terrain.height[index];
      if (camera.zoom >= NUMBERS_MIN_ZOOM) {
        ctx.fillStyle = '#000b';
        ctx.font = `700 ${Math.round(halfH * 0.75)}px "Alegreya Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(level), x, y);
      } else if (level > 0) {
        ctx.fillStyle = `rgba(255, 246, 222, ${level / (MAX_HEIGHT * 1.6)})`;
        diamond(x, y, halfW, halfH, true);
      }
    }
    if (layers.flat && terrain.handPicked.has(index)) {
      ctx.strokeStyle = '#fff';
      ctx.fillStyle = '#b3261e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(3, halfW * 0.3), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function drawMinimap() {
    const size = terrain.size;
    if (miniImage === null) {
      miniImage = new OffscreenCanvas(size, size);
      const image = new ImageData(size, size);
      for (let index = 0; index < size * size; index++) {
        const [red, green, blue] = hexToRgb(terrain.road[index] === 1 ? ROAD_COLOUR : fillOf(index));
        image.data.set([red, green, blue, 255], index * 4);
      }
      miniImage.getContext('2d').putImageData(image, 0, 0);
    }
    const width = minimap.clientWidth;
    const ratio = window.devicePixelRatio;
    if (minimap.width !== Math.round(width * ratio)) minimap.width = minimap.height = Math.round(width * ratio);
    miniCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    miniCtx.clearRect(0, 0, width, width);
    const mapHeight = width * MINIMAP_RATIO;
    const top = (width - mapHeight) / 2;
    miniCtx.imageSmoothingEnabled = true;
    miniCtx.drawImage(miniImage, 0, top, width, mapHeight);
    const scale = width / (size * CELL_W);
    const a = toWorld({ x: 0, y: 0 });
    const b = toWorld({ x: canvas.clientWidth, y: canvas.clientHeight });
    miniCtx.strokeStyle = MINIMAP_VIEW_COLOUR;
    miniCtx.lineWidth = 1.5;
    miniCtx.strokeRect(a.x * scale, top + a.y * scale, (b.x - a.x) * scale, (b.y - a.y) * scale);
  }

  function moveCameraFromMinimap(event) {
    const width = minimap.clientWidth;
    const scale = (terrain.size * CELL_W) / width;
    view.centreOn({ x: event.offsetX * scale, y: (event.offsetY - (width - width * MINIMAP_RATIO) / 2) * scale });
  }

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    if (event.button === MIDDLE_BUTTON || (event.button === 0 && spaceHeld)) {
      pan = { x: event.clientX, y: event.clientY };
      canvas.style.cursor = 'grabbing';
      event.preventDefault();
    } else if (event.button === RIGHT_BUTTON) view.cancel();
    else if (event.button === 0) interaction?.down?.(pointOf(event));
    invalidate();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (pan !== null) {
      view.panBy(pan.x - event.clientX, pan.y - event.clientY);
      pan = { x: event.clientX, y: event.clientY };
      return;
    }
    const point = pointOf(event);
    view.hover = point;
    onCursor(point.hex);
    interaction?.move?.(point);
    invalidate();
  });
  canvas.addEventListener('pointerup', (event) => {
    if (pan !== null) {
      pan = null;
      view.setSpace(spaceHeld);
      return;
    }
    if (event.button === 0) interaction?.up?.(pointOf(event));
    invalidate();
  });
  canvas.addEventListener('pointerleave', () => {
    view.hover = null;
    onCursor(null);
    invalidate();
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const before = toWorld({ x: event.offsetX, y: event.offsetY });
      stepZoom(camera.zoom * Math.exp(-event.deltaY * WHEEL_ZOOM_RATE));
      const after = toWorld({ x: event.offsetX, y: event.offsetY });
      camera.x += before.x - after.x;
      camera.y += before.y - after.y;
    },
    { passive: false },
  );
  minimap.addEventListener('pointerdown', (event) => {
    minimap.setPointerCapture(event.pointerId);
    moveCameraFromMinimap(event);
  });
  minimap.addEventListener('pointermove', (event) => {
    if (event.buttons === 1) moveCameraFromMinimap(event);
  });
  new ResizeObserver(invalidate).observe(canvas);
  new ResizeObserver(invalidate).observe(minimap);
  return view;
}

export { fromNode, toNode };

function hexToRgb(colour) {
  return [1, 3, 5].map((start) => parseInt(colour.slice(start, start + 2), 16));
}

function multiply(colour, tint) {
  return `#${hexToRgb(colour)
    .map((channel, index) => Math.min(255, Math.round((channel * tint[index]) / TINT_NEUTRAL)).toString(16).padStart(2, '0'))
    .join('')}`;
}

function shade(colour, factor) {
  return `#${hexToRgb(colour)
    .map((channel) => Math.min(255, Math.round(channel * factor)).toString(16).padStart(2, '0'))
    .join('')}`;
}
