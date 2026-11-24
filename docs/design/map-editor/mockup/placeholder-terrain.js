// The placeholder terrain behind the mock map view: a small grid of ground kinds and height levels
// with brushes, a clipboard and undo. It stands in for the real map documents.

export const GRID = 36;
export const MAX_HEIGHT = 9;
export const STEEP_HEIGHT = 6;
const UNDO_LIMIT = 50;
const CIRCLE_EDGE_SLACK = 0.3;
const LAKE = { c: 20, r: 14, radius: 5.5, beach: 7 };

export function createTerrain(grounds, water) {
  const kindIndex = Object.fromEntries([...grounds, ...water].map((kind, index) => [kind.id, index]));
  const undoStack = [];
  const redoStack = [];
  let baseGround = kindIndex.grass;

  const terrain = {
    ground: new Uint8Array(GRID * GRID),
    height: new Uint8Array(GRID * GRID),
    isWater: (index) => terrain.ground[index] >= grounds.length,
    history: () => ({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 }),
    undo: () => swapHistory(undoStack, redoStack),
    redo: () => swapHistory(redoStack, undoStack),
    remember() {
      undoStack.push({ ground: terrain.ground.slice(), height: terrain.height.slice() });
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      redoStack.length = 0;
    },
    reset(groundId) {
      baseGround = kindIndex[groundId];
      terrain.ground.fill(baseGround);
      terrain.height.fill(0);
      undoStack.length = 0;
      redoStack.length = 0;
    },
    forRegion,
    brushCells(centre, size, shape) {
      const reach = (size - 1) / 2;
      const cells = [];
      forRegion({ c0: Math.ceil(centre.c - reach), r0: Math.ceil(centre.r - reach), c1: centre.c + reach, r1: centre.r + reach }, (index, c, r) => {
        if (shape === 'circle' && Math.hypot(c - centre.c, r - centre.r) > reach + CIRCLE_EDGE_SLACK) return;
        cells.push(index);
      });
      return cells;
    },
    applyBrush(centre, tool) {
      const { ground, height } = terrain;
      const before = tool.id === 'smooth' ? height.slice() : null;
      for (const index of terrain.brushCells(centre, tool.size, tool.shape)) {
        const wet = terrain.isWater(index);
        if (tool.id === 'ground') ground[index] = kindIndex[tool.kind];
        if (tool.id === 'water') {
          ground[index] = kindIndex[tool.waterKind];
          height[index] = 0;
        }
        if (tool.id === 'eraser') {
          if (tool.eraseGround) ground[index] = baseGround;
          if (tool.eraseHeight) height[index] = 0;
        }
        if (wet) continue;
        if (tool.id === 'raise') height[index] = Math.min(MAX_HEIGHT, height[index] + tool.strength);
        if (tool.id === 'lower') height[index] = Math.max(0, height[index] - tool.strength);
        if (tool.id === 'flatten') height[index] = tool.level;
        if (tool.id === 'smooth') height[index] = Math.round(neighbourMean(before, index));
      }
    },
    readRegion(region) {
      const cols = region.c1 - region.c0 + 1;
      const rows = region.r1 - region.r0 + 1;
      const copy = { cols, rows, ground: new Uint8Array(cols * rows), height: new Uint8Array(cols * rows) };
      forRegion(region, (index, c, r) => {
        const target = (r - region.r0) * cols + (c - region.c0);
        copy.ground[target] = terrain.ground[index];
        copy.height[target] = terrain.height[index];
      });
      return copy;
    },
    clearRegion(region) {
      forRegion(region, (index) => {
        terrain.ground[index] = baseGround;
        terrain.height[index] = 0;
      });
    },
    stamp(at, clip) {
      forRegion(regionAt(at, clip), (index, c, r) => {
        const source = (r - at.r) * clip.cols + (c - at.c);
        terrain.ground[index] = clip.ground[source];
        terrain.height[index] = clip.height[source];
      });
    },
  };

  seed();
  return terrain;

  // A fixed lake, a beach and a few hills, so the first screen is not an empty plain.
  function seed() {
    forRegion({ c0: 0, r0: 0, c1: GRID - 1, r1: GRID - 1 }, (index, c, r) => {
      const distance = Math.hypot(c - LAKE.c, r - LAKE.r);
      const wave = Math.sin(c * 0.33) + Math.cos(r * 0.27) + Math.sin((c + r) * 0.19);
      const level = Math.min(MAX_HEIGHT, Math.max(0, Math.round(wave * 2)));
      if (distance < LAKE.radius) {
        terrain.ground[index] = kindIndex[distance < LAKE.radius / 2 ? 'deep' : 'shallow'];
      } else if (distance < LAKE.beach) {
        terrain.ground[index] = kindIndex.sand;
      } else {
        terrain.ground[index] = kindIndex[level >= STEEP_HEIGHT - 1 ? 'rock' : level >= 3 ? 'darkgrass' : 'grass'];
        terrain.height[index] = level;
      }
    });
  }

  function swapHistory(from, to) {
    const state = from.pop();
    if (state === undefined) return;
    to.push({ ground: terrain.ground, height: terrain.height });
    terrain.ground = state.ground;
    terrain.height = state.height;
  }

  function neighbourMean(levels, index) {
    const c = index % GRID;
    const r = Math.floor(index / GRID);
    let sum = 0;
    let count = 0;
    forRegion({ c0: c - 1, r0: r - 1, c1: c + 1, r1: r + 1 }, (near) => {
      sum += levels[near];
      count += 1;
    });
    return sum / count;
  }
}

export function regionAt(at, clip) {
  return { c0: at.c, r0: at.r, c1: at.c + clip.cols - 1, r1: at.r + clip.rows - 1 };
}

// Visits the cells of a region that lie on the grid.
function forRegion(region, visit) {
  for (let r = Math.max(0, region.r0); r <= Math.min(GRID - 1, region.r1); r++) {
    for (let c = Math.max(0, region.c0); c <= Math.min(GRID - 1, region.c1); c++) visit(r * GRID + c, c, r);
  }
}

export function rotateClip(clip) {
  const { cols, rows } = clip;
  const turned = { cols: rows, rows: cols, ground: new Uint8Array(clip.ground.length), height: new Uint8Array(clip.height.length) };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const target = c * rows + (rows - 1 - r);
      turned.ground[target] = clip.ground[r * cols + c];
      turned.height[target] = clip.height[r * cols + c];
    }
  }
  return turned;
}
