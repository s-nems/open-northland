// The region tool: a rectangle as the author drags it on screen, a clipboard, and a ghost that shows
// the content where it will land. Move keeps the source until the drop. Mirrors and the half turn
// are exact on the staggered raster; the quarter turn resamples, because a cell is wider than tall.

import { CELL_W, ROW_STEP, cellWorld, fromNode, toNode } from './map-view.js';

const HALF_W = CELL_W / 2;
const NODE_H = ROW_STEP / 2;
const MIN_DRAG_PX = 4;
const GHOST_ALPHA = 0.82;
const GOLD = '#ffe9a8';

export function createRegion({ view, record, onState }) {
  const terrain = view.terrain;
  const region = {
    mode: 'idle',
    selection: null,
    clipboard: null,
    orientation: { flipX: false, flipY: false, quarter: false },
    interaction: { cursor: 'crosshair', down, move, up, cancel, draw },
    copy,
    paste: () => clipboardMode('paste'),
    move: startMove,
    deselect,
    orient,
    draw,
    describeOrientation,
  };
  let drag = null;
  let anchor = null;
  return region;

  function cellsIn(rect) {
    const cells = [];
    for (let r = Math.max(0, Math.ceil(rect.y0 / ROW_STEP)); r <= Math.min(terrain.size - 1, Math.floor(rect.y1 / ROW_STEP)); r++) {
      for (let c = 0; c < terrain.size; c++) {
        const x = cellWorld(c, r).x;
        if (x >= rect.x0 && x <= rect.x1) cells.push({ c, r });
      }
    }
    return cells;
  }

  function setMode(mode) {
    region.mode = mode;
    onState();
    view.invalidate();
  }

  function down(point) {
    if (region.mode === 'paste' || region.mode === 'move') return drop(point);
    drag = { from: point.world, screen: point.screen };
    region.selection = null;
    setMode('selecting');
  }

  function move(point) {
    anchor = point.cell ?? anchor;
    if (region.mode !== 'selecting' || drag === null) return;
    const rect = { x0: Math.min(drag.from.x, point.world.x), y0: Math.min(drag.from.y, point.world.y), x1: Math.max(drag.from.x, point.world.x), y1: Math.max(drag.from.y, point.world.y) };
    region.selection = { rect, cells: cellsIn(rect) };
    onState();
  }

  function up(point) {
    if (region.mode !== 'selecting') return;
    const tooSmall = drag === null || Math.hypot(point.screen.x - drag.screen.x, point.screen.y - drag.screen.y) < MIN_DRAG_PX || region.selection?.cells.length === 0;
    if (tooSmall) region.selection = null;
    drag = null;
    setMode('idle');
  }

  // Esc and the right button step back once: out of paste or move first, then out of the selection.
  function cancel() {
    if (region.mode === 'paste' || region.mode === 'move') {
      if (region.mode === 'move') region.clipboard = region.moveSaved;
      setMode('idle');
      return true;
    }
    if (region.selection === null) return false;
    deselect();
    return true;
  }

  function deselect() {
    region.selection = null;
    setMode('idle');
  }

  function grab() {
    const { cells } = region.selection;
    const origin = toNode(cells[0].c, cells[0].r);
    const left = Math.min(...cells.map((cell) => toNode(cell.c, cell.r).x));
    const items = new Map();
    let width = 0;
    let height = 0;
    for (const cell of cells) {
      const node = toNode(cell.c, cell.r);
      const index = terrain.index(cell.c, cell.r);
      const item = { dx: node.x - left, dy: node.y - origin.y, ground: terrain.ground[index], height: terrain.height[index] };
      width = Math.max(width, item.dx);
      height = Math.max(height, item.dy);
      items.set(`${item.dx},${item.dy}`, item);
    }
    return { items, width, height, cols: Math.round(width / 2) + 1, rows: height / 2 + 1 };
  }

  function copy() {
    if (region.selection === null) return;
    region.clipboard = grab();
    region.orientation = { flipX: false, flipY: false, quarter: false };
    onState();
  }

  function clipboardMode(mode) {
    if (region.clipboard === null) return;
    anchor ??= view.cellAt({ x: view.camera.x, y: view.camera.y });
    setMode(mode);
  }

  function startMove() {
    if (region.selection === null) return;
    region.moveSaved = region.clipboard;
    region.clipboard = grab();
    region.orientation = { flipX: false, flipY: false, quarter: false };
    clipboardMode('move');
  }

  function orient(kind) {
    if (region.clipboard === null) return;
    const turn = region.orientation;
    if (kind === 'flipX' || kind === 'half') turn.flipX = !turn.flipX;
    if (kind === 'flipY' || kind === 'half') turn.flipY = !turn.flipY;
    if (kind === 'quarter') turn.quarter = !turn.quarter;
    // Turning shows its result at once: the ghost appears even before "Wklej" is pressed.
    if (region.mode === 'idle') clipboardMode('paste');
    else setMode(region.mode);
  }

  function describeOrientation() {
    const { flipX, flipY, quarter } = region.orientation;
    const words = [];
    if (quarter) words.push('obrócony o 90° (kształt rozciągnięty)');
    if (flipX && flipY) words.push('obrócony o 180°');
    else if (flipX) words.push('odbity w poziomie');
    else if (flipY) words.push('odbity w pionie');
    return words.length === 0 ? 'bez zmian' : words.join(', ');
  }

  // Where each clipboard cell lands when the ghost is centred on `centre`.
  function placed(centre) {
    const { items, width, height } = region.clipboard;
    const { flipX, flipY, quarter } = region.orientation;
    const at = toNode(centre.c, centre.r);
    const result = [];
    const put = (node, item) => {
      const cell = fromNode(node.x, node.y);
      if (terrain.inside(cell.c, cell.r)) result.push({ ...cell, ground: item.ground, height: item.height });
    };
    if (!quarter) {
      const halfWidth = Math.round(width / 2);
      const halfHeight = Math.round(height / 4) * 2;
      for (const item of items.values()) put({ x: at.x + (flipX ? width - item.dx : item.dx) - halfWidth, y: at.y + (flipY ? height - item.dy : item.dy) - halfHeight }, item);
      return result;
    }
    // Quarter turn: walk the target cells and look each one up in the source, so no holes appear.
    const worldWidth = width * HALF_W;
    const worldHeight = height * NODE_H;
    const centreWorld = cellWorld(centre.c, centre.r);
    for (const cell of cellsIn({ x0: centreWorld.x - worldHeight / 2, x1: centreWorld.x + worldHeight / 2, y0: centreWorld.y - worldWidth / 2, y1: centreWorld.y + worldWidth / 2 })) {
      const world = cellWorld(cell.c, cell.r);
      let sourceX = world.y - centreWorld.y + worldWidth / 2;
      let sourceY = worldHeight / 2 - (world.x - centreWorld.x);
      if (flipX) sourceX = worldWidth - sourceX;
      if (flipY) sourceY = worldHeight - sourceY;
      const dy = Math.round(sourceY / NODE_H / 2) * 2;
      const dx = Math.round(sourceX / HALF_W);
      const item = items.get(`${dx},${dy}`) ?? items.get(`${dx + 1},${dy}`) ?? items.get(`${dx - 1},${dy}`);
      if (item !== undefined) result.push({ ...cell, ground: item.ground, height: item.height });
    }
    return result;
  }

  function drop(point) {
    if (point.cell === null) return;
    const moving = region.mode === 'move';
    const commit = record(moving ? 'przeniesienie fragmentu' : 'wklejenie fragmentu');
    const cells = placed(point.cell);
    if (moving) {
      const first = region.selection.cells[0];
      const outside = terrain.inside(first.c - 1, first.r) ? terrain.ground[terrain.index(first.c - 1, first.r)] : terrain.ground[terrain.index(first.c, first.r)];
      for (const cell of region.selection.cells) {
        terrain.ground[terrain.index(cell.c, cell.r)] = outside;
        terrain.height[terrain.index(cell.c, cell.r)] = 0;
      }
    }
    for (const cell of cells) {
      terrain.ground[terrain.index(cell.c, cell.r)] = cell.ground;
      terrain.height[terrain.index(cell.c, cell.r)] = cell.height;
    }
    commit();
    view.terrainChanged();
    if (moving) {
      region.clipboard = region.moveSaved;
      region.selection = null;
      setMode('idle');
    }
  }

  function draw({ ctx, zoom }) {
    if (region.selection !== null) {
      const a = view.toScreen({ x: region.selection.rect.x0, y: region.selection.rect.y0 });
      const b = view.toScreen({ x: region.selection.rect.x1, y: region.selection.rect.y1 });
      const moving = region.mode === 'move';
      ctx.fillStyle = moving ? '#0f151299' : '#ffe9a81f';
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([7, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#14110c';
      ctx.strokeRect(a.x - 1, a.y - 1, b.x - a.x + 2, b.y - a.y + 2);
      ctx.strokeStyle = GOLD;
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
      if (moving) tag(ctx, 'stąd zniknie dopiero po upuszczeniu', (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    if ((region.mode !== 'paste' && region.mode !== 'move') || anchor === null) return;
    const halfW = HALF_W * zoom;
    const halfH = ROW_STEP * zoom;
    let top = Infinity;
    let middle = 0;
    ctx.globalAlpha = GHOST_ALPHA;
    const cells = placed(anchor);
    for (const cell of cells) {
      const { x, y } = view.toScreen(cellWorld(cell.c, cell.r));
      ctx.fillStyle = view.kinds[cell.ground].colour;
      ctx.beginPath();
      ctx.moveTo(x, y - halfH);
      ctx.lineTo(x + halfW, y);
      ctx.lineTo(x, y + halfH);
      ctx.lineTo(x - halfW, y);
      ctx.fill();
      top = Math.min(top, y - halfH);
      middle += x / cells.length;
    }
    ctx.globalAlpha = 1;
    if (cells.length > 0) tag(ctx, `${region.mode === 'move' ? 'Przenosisz' : 'Wklejasz'} ${describeOrientation() === 'bez zmian' ? 'bez zmian' : `fragment: ${describeOrientation()}`}. Kliknij, żeby ${region.mode === 'move' ? 'upuścić' : 'wkleić'}`, middle, top - 14);
  }
}

function tag(ctx, text, x, y) {
  ctx.font = '700 12.5px "Alegreya Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 14;
  ctx.fillStyle = '#3a2c10f0';
  ctx.fillRect(x - width / 2, y - 10, width, 20);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1;
  ctx.strokeRect(x - width / 2, y - 10, width, 20);
  ctx.fillStyle = '#fff6de';
  ctx.fillText(text, x, y);
}
