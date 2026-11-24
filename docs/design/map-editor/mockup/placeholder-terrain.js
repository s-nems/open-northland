// The placeholder terrain behind the mock map view: a grid of ground kinds and heights with brushes
// and undo. It stands in for the real map documents. Rows are staggered like the game's raster.

export const MAX_HEIGHT = 9;
export const STEEP_HEIGHT = 6;
const UNDO_LIMIT = 40;
const CIRCLE_EDGE_SLACK = 0.3;
const SEED = 20260;
const HILL_COUNT_PER_10K_CELLS = 5;
const HAND_PICKED_SHARE = 0.004;

// Half-cell lattice of the simulation and of map scripts: cell (c, r) sits at node (2c + (r & 1), 2r).
export const toNode = (c, r) => ({ x: 2 * c + (r & 1), y: 2 * r });
export const fromNode = (x, y) => {
  const r = Math.round(y / 2);
  return { c: Math.floor((x - (r & 1)) / 2), r };
};

export function mulberry(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTerrain(kinds) {
  const kindIndex = Object.fromEntries(kinds.map((kind, index) => [kind.id, index]));
  const undoStack = [];
  const redoStack = [];

  const terrain = {
    size: 0,
    ground: new Uint8Array(0),
    height: new Uint8Array(0),
    // Cells whose styk or shade the author chose by hand; the flat view marks them.
    handPicked: new Set(),
    kindOf: (index) => kinds[terrain.ground[index]],
    isWater: (index) => kinds[terrain.ground[index]].id === 'shallow' || kinds[terrain.ground[index]].id === 'deep',
    index: (c, r) => r * terrain.size + c,
    inside: (c, r) => c >= 0 && r >= 0 && c < terrain.size && r < terrain.size,
    history: () => ({ undo: undoStack.at(-1)?.label ?? null, redo: redoStack.at(-1)?.label ?? null }),
    undo: () => swapHistory(undoStack, redoStack),
    redo: () => swapHistory(redoStack, undoStack),
    remember(label, stage) {
      undoStack.push({ label, stage, ground: terrain.ground.slice(), height: terrain.height.slice() });
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      redoStack.length = 0;
    },
    blank(size, groundId) {
      resize(size);
      terrain.ground.fill(kindIndex[groundId]);
    },
    demo(size) {
      resize(size);
      paintDemo();
    },
    brushCells(centre, size, shape) {
      const reach = (size - 1) / 2;
      const cells = [];
      const origin = toNode(centre.c, centre.r);
      for (let r = Math.ceil(centre.r - reach); r <= centre.r + reach; r++) {
        for (let c = Math.ceil(centre.c - reach) - 1; c <= centre.c + reach + 1; c++) {
          if (!terrain.inside(c, r)) continue;
          const node = toNode(c, r);
          const dx = (node.x - origin.x) / 2;
          const dy = (node.y - origin.y) / 2;
          const far = shape === 'circle' ? Math.hypot(dx, dy) > reach + CIRCLE_EDGE_SLACK : Math.abs(dx) > reach;
          if (!far) cells.push(terrain.index(c, r));
        }
      }
      return cells;
    },
    // Returns how many hand-picked cells the stroke replaced, so the tool can say so.
    applyBrush(centre, tool) {
      const { ground, height } = terrain;
      const before = tool.id === 'smooth' ? height.slice() : null;
      let lostHandPicked = 0;
      for (const index of terrain.brushCells(centre, tool.size, tool.shape)) {
        if (terrain.handPicked.delete(index)) lostHandPicked++;
        if (tool.id === 'ground') ground[index] = kindIndex[tool.kind];
        if (tool.id === 'water') {
          ground[index] = kindIndex[tool.waterKind];
          height[index] = 0;
        }
        if (terrain.isWater(index)) continue;
        if (tool.id === 'raise') height[index] = Math.min(MAX_HEIGHT, height[index] + tool.strength);
        if (tool.id === 'lower') height[index] = Math.max(0, height[index] - tool.strength);
        if (tool.id === 'level') height[index] = tool.level;
        if (tool.id === 'smooth') height[index] = Math.round(neighbourAverage(before, index));
      }
      return lostHandPicked;
    },
  };
  return terrain;

  function resize(size) {
    terrain.size = size;
    terrain.ground = new Uint8Array(size * size);
    terrain.height = new Uint8Array(size * size);
    terrain.handPicked.clear();
    undoStack.length = 0;
    redoStack.length = 0;
  }

  function swapHistory(from, to) {
    const step = from.pop();
    if (step === undefined) return null;
    to.push({ label: step.label, stage: step.stage, ground: terrain.ground.slice(), height: terrain.height.slice() });
    terrain.ground = step.ground;
    terrain.height = step.height;
    return step;
  }

  function neighbourAverage(height, index) {
    const size = terrain.size;
    const c = index % size;
    const r = (index - c) / size;
    let sum = 0;
    let count = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!terrain.inside(c + dc, r + dr)) continue;
        sum += height[terrain.index(c + dc, r + dr)];
        count++;
      }
    }
    return sum / count;
  }

  // A fjord map: sea in the north-west, a river, sand shores, hills and a snowy ridge.
  function paintDemo() {
    const size = terrain.size;
    const random = mulberry(SEED);
    const blob = (cx, cy, radius, apply) => {
      for (let r = Math.max(0, Math.floor(cy - radius)); r < Math.min(size, cy + radius); r++) {
        for (let c = Math.max(0, Math.floor(cx - radius)); c < Math.min(size, cx + radius); c++) {
          const distance = Math.hypot(c - cx, r - cy) / radius;
          if (distance < 1) apply(terrain.index(c, r), distance);
        }
      }
    };
    terrain.ground.fill(kindIndex.grass);
    for (let patch = 0; patch < size / 3; patch++) {
      const kind = ['meadow', 'darkgrass', 'litter', 'soil'][patch % 4];
      blob(random() * size, random() * size, size * (0.04 + random() * 0.07), (index) => (terrain.ground[index] = kindIndex[kind]));
    }
    const hills = Math.round((size * size * HILL_COUNT_PER_10K_CELLS) / 10000);
    for (let hill = 0; hill < hills; hill++) {
      const peak = 3 + Math.floor(random() * 6);
      blob(size * (0.3 + random() * 0.7), random() * size, size * (0.05 + random() * 0.08), (index, distance) => {
        const level = Math.round(peak * (1 - distance));
        terrain.height[index] = Math.max(terrain.height[index], level);
        if (level >= STEEP_HEIGHT) terrain.ground[index] = kindIndex[level > STEEP_HEIGHT + 1 ? 'snow' : 'rock'];
      });
    }
    const water = (cx, cy, radius) => {
      blob(cx, cy, radius + 3, (index) => {
        if (!terrain.isWater(index)) terrain.ground[index] = kindIndex.sand;
        terrain.height[index] = Math.min(terrain.height[index], 1);
      });
      blob(cx, cy, radius, (index, distance) => {
        terrain.ground[index] = kindIndex[distance < 0.6 ? 'deep' : 'shallow'];
        terrain.height[index] = 0;
      });
    };
    for (let step = 0; step <= 30; step++) {
      const along = step / 30;
      water(size * (0.02 + along * 0.5), size * (0.62 - along * 0.2 + Math.sin(along * 6) * 0.05), size * (0.11 - along * 0.07));
    }
    water(size * 0.72, size * 0.55, size * 0.06);
    for (let pick = 0; pick < size * size * HAND_PICKED_SHARE; pick++) {
      const index = Math.floor(random() * size * size);
      if (!terrain.isWater(index)) terrain.handPicked.add(index);
    }
  }
}
