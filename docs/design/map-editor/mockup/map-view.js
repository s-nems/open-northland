// Placeholder map view: the placeholder terrain drawn as a diamond grid on a canvas. It stands in for
// the game renderer only so brushes, overlays, selection and undo can be judged.

import { GRID, STEEP_HEIGHT, createTerrain, regionAt, rotateClip } from './placeholder-terrain.js';

const TILE_ASPECT = 0.5;
const LIFT_PER_LEVEL = 0.12;
const VIEW_MARGIN_CELLS = 3;
const MIN_TILE_FOR_NUMBERS = 22;
const HEIGHT_LIGHTEN = 0.035;
const WALL_SHADE = '#00000059';
const TERRITORY_RADIUS = 8;
const PLAYER_STARTS = [
  { c: 8, r: 9, colour: '#3f7fd9' },
  { c: 27, r: 26, colour: '#a765d6' },
];
// 'none' is the state outside the Terrain stage: the cursor shows, nothing is painted.
const SINGLE_CELL_TOOLS = ['region', 'manual', 'none'];
const PASS_TINT = { blocked: '#d9463fa0', walkOnly: '#e0a03c90', buildable: '#5fbf5f70' };

export function createMapView({ canvas, minimap, grounds, water, onCursor, onChange, onSelection, onPick }) {
  const ctx = canvas.getContext('2d');
  const miniCtx = minimap.getContext('2d');
  const colours = [...grounds, ...water].map((kind) => kind.colour);
  const terrain = createTerrain(grounds, water);
  const overlays = { grid: false, heights: false, passability: false, territories: false };
  const view = { width: 0, height: 0, tile: 0, originX: 0, originY: 0, zoom: 1 };
  let hover = null;
  let pressed = false;
  let lastApplied = null;
  let selection = null;
  let dragStart = null;
  let clipboard = null;
  let pasting = false;
  let picked = null;
  let marker = null;
  let redrawQueued = false;

  const api = {
    tool: { id: 'ground', size: 3, shape: 'circle', strength: 1, kind: 'grass', waterKind: 'shallow', level: 2, eraseGround: true, eraseHeight: true },
    nominalSize: 200,
    setOverlay(name, on) {
      overlays[name] = on;
      queueRedraw();
    },
    setZoom(zoom) {
      view.zoom = zoom;
      layout();
    },
    setMarker(cell) {
      marker = cell;
      queueRedraw();
    },
    clearTransient() {
      selection = null;
      pasting = false;
      picked = null;
      onSelection(null);
      queueRedraw();
    },
    reset(groundId) {
      terrain.reset(groundId);
      api.clearTransient();
      changed();
    },
    undo() {
      terrain.undo();
      changed();
    },
    redo() {
      terrain.redo();
      changed();
    },
    copy() {
      if (selection === null) return false;
      clipboard = terrain.readRegion(selection);
      return true;
    },
    cut() {
      if (!api.copy()) return false;
      terrain.remember();
      terrain.clearRegion(selection);
      pasting = true;
      changed();
      return true;
    },
    startPaste() {
      pasting = clipboard !== null;
      queueRedraw();
      return pasting;
    },
    rotateClipboard() {
      if (clipboard === null) return false;
      clipboard = rotateClip(clipboard);
      queueRedraw();
      return true;
    },
    clipboardSize: () => (clipboard === null ? null : { cols: scaleToMap(clipboard.cols), rows: scaleToMap(clipboard.rows) }),
  };

  new ResizeObserver(layout).observe(canvas);
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mousedown', onDown);
  window.addEventListener('mouseup', onUp);
  canvas.addEventListener('mouseleave', () => {
    hover = null;
    onCursor(null);
    queueRedraw();
  });
  return api;

  function layout() {
    const dpr = window.devicePixelRatio || 1;
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    canvas.width = Math.round(view.width * dpr);
    canvas.height = Math.round(view.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const span = GRID + VIEW_MARGIN_CELLS;
    view.tile = Math.min(view.width / span, view.height / (span * TILE_ASPECT)) * view.zoom;
    view.originX = view.width / 2;
    view.originY = (view.height - GRID * view.tile * TILE_ASPECT) / 2;
    draw();
  }

  function queueRedraw() {
    if (redrawQueued) return;
    redrawQueued = true;
    requestAnimationFrame(() => {
      redrawQueued = false;
      draw();
    });
  }

  function changed() {
    onChange(terrain.history());
    queueRedraw();
  }

  function project(c, r, level, frame = view) {
    return {
      x: frame.originX + ((c - r) * frame.tile) / 2,
      y: frame.originY + ((c + r) * frame.tile * TILE_ASPECT) / 2 - level * frame.tile * LIFT_PER_LEVEL,
    };
  }

  // Traces a cell's top face, or with `drop` the two faces that fall from its front edges to the ground.
  function trace(target, c, r, level, frame, drop = 0) {
    const top = project(c, r, level, frame);
    const halfW = frame.tile / 2;
    const halfH = (frame.tile * TILE_ASPECT) / 2;
    target.beginPath();
    target.moveTo(top.x - halfW, top.y + halfH);
    if (drop === 0) target.lineTo(top.x, top.y);
    target.lineTo(top.x + halfW, top.y + halfH);
    if (drop > 0) {
      target.lineTo(top.x + halfW, top.y + halfH + drop);
      target.lineTo(top.x, top.y + 2 * halfH + drop);
      target.lineTo(top.x - halfW, top.y + halfH + drop);
    } else {
      target.lineTo(top.x, top.y + 2 * halfH);
    }
    target.closePath();
  }

  function cellAt(event) {
    const rect = canvas.getBoundingClientRect();
    // The shell may be scaled as a whole, so screen pixels are converted back to layout pixels.
    const scale = rect.width / canvas.clientWidth;
    const a = ((event.clientX - rect.left) / scale - view.originX) / (view.tile / 2);
    const b = ((event.clientY - rect.top) / scale - view.originY) / ((view.tile * TILE_ASPECT) / 2);
    const c = Math.floor((a + b) / 2);
    const r = Math.floor((b - a) / 2);
    return c >= 0 && r >= 0 && c < GRID && r < GRID ? { c, r } : null;
  }

  function passability(index) {
    if (terrain.isWater(index)) return 'blocked';
    return terrain.height[index] >= STEEP_HEIGHT ? 'walkOnly' : 'buildable';
  }

  function drawTerrain(target, frame, detailed) {
    const { ground, height } = terrain;
    for (let depth = 0; depth <= 2 * (GRID - 1); depth++) {
      for (let c = Math.max(0, depth - GRID + 1); c <= Math.min(depth, GRID - 1); c++) {
        const r = depth - c;
        const index = r * GRID + c;
        const level = height[index];
        if (level > 0) {
          trace(target, c, r, level, frame, level * frame.tile * LIFT_PER_LEVEL);
          target.fillStyle = colours[ground[index]];
          target.fill();
          target.fillStyle = WALL_SHADE;
          target.fill();
        }
        trace(target, c, r, level, frame);
        target.fillStyle = colours[ground[index]];
        target.fill();
        target.fillStyle = `rgba(255,255,255,${level * HEIGHT_LIGHTEN})`;
        target.fill();
        if (!detailed) continue;
        if (overlays.passability) {
          target.fillStyle = PASS_TINT[passability(index)];
          target.fill();
        }
        if (overlays.territories) {
          const owner = PLAYER_STARTS.find((start) => Math.hypot(c - start.c, r - start.r) <= TERRITORY_RADIUS);
          if (owner !== undefined) {
            target.fillStyle = `${owner.colour}66`;
            target.fill();
          }
        }
        if (overlays.grid) {
          target.strokeStyle = '#00000040';
          target.lineWidth = 1;
          target.stroke();
        }
        if (overlays.heights && frame.tile >= MIN_TILE_FOR_NUMBERS) {
          const centre = project(c, r, level, frame);
          target.fillStyle = '#000000c0';
          target.fillText(String(level), centre.x, centre.y + (frame.tile * TILE_ASPECT) / 2);
        }
      }
    }
  }

  function outline(cells, fill, stroke) {
    for (const index of cells) {
      trace(ctx, index % GRID, Math.floor(index / GRID), terrain.height[index], view);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function regionCells(region) {
    const cells = [];
    terrain.forRegion(region, (index) => cells.push(index));
    return cells;
  }

  function draw() {
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.font = `${Math.max(8, view.tile * 0.3)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawTerrain(ctx, view, true);
    if (selection !== null) outline(regionCells(selection), '#ffffff2e', '#f3e3bb');
    if (picked !== null) outline([picked.r * GRID + picked.c], '#f3e3bb66', '#ffffff');
    if (hover !== null) {
      if (pasting && clipboard !== null) outline(regionCells(regionAt(hover, clipboard)), '#efd28f55', '#efd28f');
      else if (SINGLE_CELL_TOOLS.includes(api.tool.id)) outline([hover.r * GRID + hover.c], '#ffffff40', '#ffffff');
      else outline(terrain.brushCells(hover, api.tool.size, api.tool.shape), '#ffffff38', '#ffffffa0');
    }
    if (marker !== null) drawMarker();
    drawMinimap();
  }

  function drawMarker() {
    const point = project(marker[0], marker[1], 0);
    ctx.strokeStyle = '#eda08d';
    ctx.lineWidth = 3;
    for (const radius of [view.tile * 0.9, view.tile * 1.6]) {
      ctx.beginPath();
      ctx.ellipse(point.x, point.y + view.tile * TILE_ASPECT * 0.5, radius, radius * TILE_ASPECT, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawMinimap() {
    const size = minimap.width;
    const tile = size / (GRID + 1);
    const frame = { tile, originX: size / 2, originY: (size - GRID * tile * TILE_ASPECT) / 2 };
    miniCtx.clearRect(0, 0, size, size);
    drawTerrain(miniCtx, frame, false);
    const shown = Math.min(1, 1 / view.zoom) * size;
    miniCtx.strokeStyle = '#f6ecd4';
    miniCtx.lineWidth = 2;
    miniCtx.strokeRect((size - shown) / 2 + 1, (size - shown * TILE_ASPECT) / 2, shown - 2, shown * TILE_ASPECT);
  }

  function onDown(event) {
    const cell = cellAt(event);
    const id = api.tool.id;
    if (cell === null || event.button !== 0 || id === 'none') return;
    if (pasting && clipboard !== null) {
      terrain.remember();
      terrain.stamp(cell, clipboard);
      pasting = false;
      return changed();
    }
    if (id === 'flatten' && event.altKey) return onPick({ level: terrain.height[cell.r * GRID + cell.c] });
    if (id === 'manual') {
      picked = cell;
      onPick({ cell });
      return queueRedraw();
    }
    pressed = true;
    if (id === 'region') {
      dragStart = cell;
      selection = { c0: cell.c, r0: cell.r, c1: cell.c, r1: cell.r };
      return queueRedraw();
    }
    terrain.remember();
    lastApplied = cell;
    terrain.applyBrush(cell, api.tool);
    queueRedraw();
  }

  function onMove(event) {
    const cell = cellAt(event);
    if (hover?.c === cell?.c && hover?.r === cell?.r) return;
    hover = cell;
    onCursor(cell === null ? null : { c: scaleToMap(cell.c), r: scaleToMap(cell.r) });
    if (pressed && cell !== null) {
      if (api.tool.id === 'region') {
        selection = { c0: Math.min(dragStart.c, cell.c), r0: Math.min(dragStart.r, cell.r), c1: Math.max(dragStart.c, cell.c), r1: Math.max(dragStart.r, cell.r) };
      } else if (lastApplied.c !== cell.c || lastApplied.r !== cell.r) {
        lastApplied = cell;
        terrain.applyBrush(cell, api.tool);
      }
    }
    queueRedraw();
  }

  function onUp() {
    if (!pressed) return;
    pressed = false;
    if (api.tool.id === 'region') {
      onSelection({ cols: scaleToMap(selection.c1 - selection.c0 + 1), rows: scaleToMap(selection.r1 - selection.r0 + 1) });
    } else {
      changed();
    }
  }

  // The placeholder grid is coarser than the map it pretends to be, so readouts use the map's units.
  function scaleToMap(cells) {
    return Math.round((cells * api.nominalSize) / GRID);
  }
}
