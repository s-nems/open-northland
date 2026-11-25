// The placeholder terrain behind the mock map view: a grid of ground kinds and heights with brushes
// and undo. It stands in for the real map documents. Rows are staggered like the game's raster.

export const MAX_HEIGHT = 9;
export const STEEP_HEIGHT = 6;
const CIRCLE_EDGE_SLACK = 0.3;
const SEED = 20260;
const HILL_COUNT_PER_10K_CELLS = 5;
const HAND_PICKED_SHARE = 0.004;
// How far one stamp of "Nierówności" may move a cell, per "Siła".
const ROUGHEN_REACH = [1, 2, 3];
// The demo map starts with one weather area, so the list of "Obszar pogody" is not empty.
const DEMO_WEATHER = { kind: 'snow', density: 60, x0: 150, y0: 30, x1: 214, y1: 78 };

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

  const terrain = {
    size: 0,
    ground: new Uint8Array(0),
    height: new Uint8Array(0),
    // Cells whose styk or shade the author chose by hand; the flat view marks them.
    handPicked: new Set(),
    // Palette index per cell, 0 untinted.
    tint: new Uint8Array(0),
    // 1 where the road lies. The format stores road nodes; the mock keeps one flag per cell.
    road: new Uint8Array(0),
    // The weather a map starts with: rectangles of nodes with a kind and a density 0 to 100.
    weather: [],
    kindOf: (index) => kinds[terrain.ground[index]],
    isWater: (index) => kinds[terrain.ground[index]].id === 'shallow' || kinds[terrain.ground[index]].id === 'deep',
    index: (c, r) => r * terrain.size + c,
    inside: (c, r) => c >= 0 && r >= 0 && c < terrain.size && r < terrain.size,
    snapshot: () => ({ ground: terrain.ground.slice(), height: terrain.height.slice(), handPicked: new Set(terrain.handPicked), tint: terrain.tint.slice(), road: terrain.road.slice(), weather: structuredClone(terrain.weather) }),
    restore(saved) {
      terrain.ground = saved.ground.slice();
      terrain.height = saved.height.slice();
      terrain.handPicked = new Set(saved.handPicked);
      terrain.tint = saved.tint.slice();
      terrain.road = saved.road.slice();
      terrain.weather = structuredClone(saved.weather);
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
    // Tint and road change no transition, so they neither skip nor drop a hand-picked cell.
    applyTint(centre, tool) {
      for (const index of terrain.brushCells(centre, tool.size, tool.shape)) {
        if (!tool.landOnly || !terrain.isWater(index)) terrain.tint[index] = tool.tint;
      }
    },
    applyRoad(centre, tool) {
      for (const index of terrain.brushCells(centre, tool.roadWidth, 'circle')) {
        if (!terrain.isWater(index)) terrain.road[index] = tool.roadMode === 'lay' ? 1 : 0;
      }
    },
    // Returns how many hand-picked cells the stroke skipped (protected) or replaced. `random` is the
    // stroke's own seeded source ("Nierówności").
    applyBrush(centre, tool, random = null) {
      const { ground, height } = terrain;
      const before = tool.id === 'smooth' ? height.slice() : null;
      let handPickedHit = 0;
      for (const index of terrain.brushCells(centre, tool.size, tool.shape)) {
        if (terrain.handPicked.has(index)) {
          handPickedHit++;
          if (tool.protect) continue;
          terrain.handPicked.delete(index);
        }
        if (tool.id === 'ground') ground[index] = kindIndex[tool.kind];
        if (tool.id === 'water') {
          ground[index] = kindIndex[tool.waterKind];
          height[index] = 0;
        }
        if (terrain.isWater(index)) continue;
        if (tool.id === 'raise') height[index] = Math.min(MAX_HEIGHT, height[index] + tool.strength);
        if (tool.id === 'lower') height[index] = Math.max(0, height[index] - tool.strength);
        if (tool.id === 'level') height[index] = tool.level;
        if (tool.id === 'roughen') {
          const reach = ROUGHEN_REACH[tool.strength - 1];
          height[index] = Math.max(0, Math.min(MAX_HEIGHT, height[index] + Math.round((random() * 2 - 1) * reach)));
        }
        if (tool.id === 'smooth') height[index] = Math.round(neighbourAverage(before, index));
      }
      return handPickedHit;
    },
  };
  return terrain;

  function resize(size) {
    terrain.size = size;
    terrain.ground = new Uint8Array(size * size);
    terrain.height = new Uint8Array(size * size);
    terrain.handPicked.clear();
    terrain.tint = new Uint8Array(size * size);
    terrain.road = new Uint8Array(size * size);
    terrain.weather = [];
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
    terrain.ground.fill(kindIndex.meadow);
    for (let patch = 0; patch < size / 3; patch++) {
      const kind = ['meadowDark', 'meadowMegaDark', 'mud', 'desertBrown'][patch % 4];
      blob(random() * size, random() * size, size * (0.04 + random() * 0.07), (index) => (terrain.ground[index] = kindIndex[kind]));
    }
    const hills = Math.round((size * size * HILL_COUNT_PER_10K_CELLS) / 10000);
    for (let hill = 0; hill < hills; hill++) {
      const peak = 3 + Math.floor(random() * 6);
      blob(size * (0.3 + random() * 0.7), random() * size, size * (0.05 + random() * 0.08), (index, distance) => {
        const level = Math.round(peak * (1 - distance));
        terrain.height[index] = Math.max(terrain.height[index], level);
        if (level >= STEEP_HEIGHT) terrain.ground[index] = kindIndex[level > STEEP_HEIGHT + 1 ? 'snow' : 'mountain'];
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
    terrain.weather = [{ id: 1, ...DEMO_WEATHER }];
    for (let pick = 0; pick < size * size * HAND_PICKED_SHARE; pick++) {
      const index = Math.floor(random() * size * size);
      if (!terrain.isWater(index)) terrain.handPicked.add(index);
    }
  }
}
