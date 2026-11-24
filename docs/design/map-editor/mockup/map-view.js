// The mock map view: a staggered raster like the game's (cell width to row step as 68 to 38), with a
// camera, layers and a minimap. Stages plug in an "interaction" (what the left button does) and
// painters (what is drawn above the terrain). The real editor draws through the game's renderer.

import { MAX_HEIGHT, STEEP_HEIGHT, createTerrain, fromNode, toNode } from './placeholder-terrain.js';

export const CELL_W = 34;
export const ROW_STEP = 19;
const HALF_W = CELL_W / 2;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const BUTTON_ZOOM_FACTOR = 1.25;
const WHEEL_ZOOM_RATE = 0.0015;
const SMALL_CELL_PX = 5;
const GRID_MIN_CELL_PX = 9;
const NUMBERS_MIN_ZOOM = 1.5;
const SEAM_OVERDRAW_PX = 0.4;
const SHADE_BASE = 0.8;
const SHADE_PER_LEVEL = 0.045;
const MIDDLE_BUTTON = 1;
const RIGHT_BUTTON = 2;
const MINIMAP_VIEW_COLOUR = '#fff6de';
const MINIMAP_RATIO = ROW_STEP / CELL_W;

export const nodeWorld = (x, y) => ({ x: x * HALF_W, y: (y * ROW_STEP) / 2 });
export const worldNode = (world) => ({ x: Math.round(world.x / HALF_W), y: Math.round((world.y * 2) / ROW_STEP) });
export const cellWorld = (c, r) => ({ x: c * CELL_W + (r & 1) * HALF_W, y: r * ROW_STEP });

export function createMapView({ canvas, minimap, kinds, onCursor, onZoom }) {
  const ctx = canvas.getContext('2d');
  const miniCtx = minimap.getContext('2d');
  const terrain = createTerrain(kinds);
  const camera = { x: 0, y: 0, zoom: 1 };
  const layers = { grid: false, heights: false, amounts: false, tint: null, flat: false };
  const painters = [];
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
    zoomStep: (direction) => setZoom(camera.zoom * BUTTON_ZOOM_FACTOR ** direction),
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
    return { screen, world, cell, node: cell === null ? null : toNode(cell.c, cell.r), event };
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
    const extra = layers.grid || layers.heights || layers.tint === 'walk' || layers.flat;
    for (let pass = 0; pass < (extra ? 2 : 1); pass++) {
      for (let r = r0; r <= r1; r++) {
        const y = (r * ROW_STEP - camera.y) * zoom + height / 2;
        for (let c = c0; c <= c1; c++) {
          const x = (c * CELL_W + (r & 1) * HALF_W - camera.x) * zoom + width / 2;
          const index = terrain.index(c, r);
          if (pass === 0) {
            const kind = terrain.ground[index];
            ctx.fillStyle = layers.flat ? flat[kind] : shades[kind][terrain.isWater(index) ? 3 : terrain.height[index]];
            if (small) ctx.fillRect(x - halfW, y - halfH / 2, halfW * 2 + 0.6, halfH + 0.6);
            else diamond(x, y, halfW + SEAM_OVERDRAW_PX, halfH + SEAM_OVERDRAW_PX, true);
          } else drawCellMarks(index, x, y, halfW, halfH);
        }
      }
    }
    const api = { ctx, view, zoom, width, height };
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

  // Layers signal by shape as well as colour: a cross for "no way through", a slash for "walk only",
  // a ring for a hand-picked cell.
  function drawCellMarks(index, x, y, halfW, halfH) {
    const visible = halfW >= GRID_MIN_CELL_PX;
    if (layers.grid && visible) {
      ctx.strokeStyle = '#0003';
      ctx.lineWidth = 1;
      diamond(x, y, halfW, halfH, false);
    }
    if (layers.tint === 'walk') {
      const kind = terrain.kindOf(index);
      const blocked = kind.blocked || terrain.height[index] >= STEEP_HEIGHT;
      if (blocked || kind.walkOnly) {
        ctx.fillStyle = blocked ? '#a8201a66' : '#f2c14e40';
        diamond(x, y, halfW, halfH, true);
        if (visible) {
          const arm = halfW * 0.35;
          ctx.strokeStyle = blocked ? '#fff' : '#2b2317';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x - arm, y + arm * 0.6);
          ctx.lineTo(x + arm, y - arm * 0.6);
          if (blocked) {
            ctx.moveTo(x - arm, y - arm * 0.6);
            ctx.lineTo(x + arm, y + arm * 0.6);
          }
          ctx.stroke();
        }
      }
    }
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
        const [red, green, blue] = hexToRgb(shades[terrain.ground[index]][terrain.isWater(index) ? 3 : terrain.height[index]]);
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
    onCursor(point.node);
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
      setZoom(camera.zoom * Math.exp(-event.deltaY * WHEEL_ZOOM_RATE));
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

function shade(colour, factor) {
  return `#${hexToRgb(colour)
    .map((channel) => Math.min(255, Math.round(channel * factor)).toString(16).padStart(2, '0'))
    .join('')}`;
}
