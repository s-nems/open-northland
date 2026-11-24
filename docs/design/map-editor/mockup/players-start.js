// Placing a start on the map: a ghost with the footprint and the ring that should stay buildable,
// red with a reason when the ground cannot hold the kit, and the walk from player to player.

import { playerLabel, playerText } from './data.js';
import { toast } from './feedback.js';
import { nodeWorld } from './map-view.js';
import { STEEP_HEIGHT, fromNode } from './placeholder-terrain.js';
import { KITS, KIT_CUSTOM, MIN_START_GAP_HEXES } from './players-data.js';
import { change, playerOf, project } from './state.js';

const GOLD = '#ffe9a8';
const INK = '#14110c';
const REFUSED = '#ff8f7a';
const CROSS_ARM_PX = 9;
// One hex of range is this tall on screen at zoom 1 (two half rows of the raster).
const RING_ROW_PX = 19;
const TAG_GAP_PX = 16;
const SELECT_MOUSE = 'zaznacza start';
const HEX_CORNERS = [
  [2, 0],
  [1, 2],
  [-1, 2],
  [-2, 0],
  [-1, -2],
  [1, -2],
];

// Hex distance on the half-cell lattice, as script ranges measure it.
export const hexDistance = (a, b) => {
  const rows = Math.abs(a.y - b.y) / 2;
  return Math.round(rows + Math.max(0, (Math.abs(a.x - b.x) - rows) / 2));
};

export const kitShape = (player) => KITS[player.kit === KIT_CUSTOM ? (player.kitBase ?? 'zwykly') : player.kit];

function hexagon(canvas, x, y, radius) {
  const unit = nodeWorld(1, 1);
  canvas.beginPath();
  HEX_CORNERS.forEach(([dx, dy], index) => canvas[index === 0 ? 'moveTo' : 'lineTo'](x + dx * unit.x * radius, y + dy * unit.y * radius));
  canvas.closePath();
}

function outline(canvas, colour, width, dash = []) {
  canvas.setLineDash(dash);
  canvas.lineWidth = width + 2;
  canvas.strokeStyle = INK;
  canvas.stroke();
  canvas.lineWidth = width;
  canvas.strokeStyle = colour;
  canvas.stroke();
  canvas.setLineDash([]);
}

function tag(canvas, text, x, y, colour) {
  canvas.font = '700 13px "Alegreya Sans", sans-serif';
  canvas.textAlign = 'center';
  canvas.textBaseline = 'middle';
  const width = canvas.measureText(text).width + 12;
  canvas.fillStyle = '#0f1512f0';
  canvas.fillRect(x - width / 2, y - 10, width, 20);
  canvas.fillStyle = colour;
  canvas.fillText(text, x, y);
}

// `ui`: the stage's shared state ({ selected, arming }); `render` redraws the panel.
export function createStartTool(ctx, ui, render) {
  const { view } = ctx;
  const terrain = view.terrain;

  // Why this place cannot hold the start of `player`, or null when it can.
  function refusal(node, player) {
    if (node === null) return 'poza mapą';
    const reach = Math.ceil(kitShape(player).footprint / 2);
    const centre = fromNode(node.x, node.y);
    for (let r = centre.r - reach; r <= centre.r + reach; r++) {
      for (let c = centre.c - reach; c <= centre.c + reach; c++) {
        if (!terrain.inside(c, r)) return 'za blisko brzegu mapy';
        const index = terrain.index(c, r);
        if (terrain.isWater(index)) return 'woda';
        if (terrain.kindOf(index).blocked) return 'skała, na której nie da się budować';
        if (terrain.height[index] >= STEEP_HEIGHT) return 'strome zbocze';
      }
    }
    const near = project.players.find((other) => other.n !== player.n && other.start !== null && hexDistance(other.start, node) < MIN_START_GAP_HEXES);
    return near === undefined ? null : `za blisko startu, który ma ${playerText(near)}: mniej niż ${MIN_START_GAP_HEXES} hexów`;
  }

  function describe() {
    const player = playerOf(ui.arming);
    if (player === undefined) return ctx.setMouse(SELECT_MOUSE);
    const reason = view.hover === null ? null : refusal(view.hover.node, player);
    ctx.setMouse(reason === null ? `stawia start: ${playerText(player)}` : `nie postawi tu startu: ${reason}`);
  }

  function arm(n) {
    const player = playerOf(n);
    if (player === undefined) return;
    ui.arming = n;
    ui.selected = n;
    ctx.marks.currentStart = n;
    ctx.arm(`${player.start === null ? 'Postaw' : 'Przestaw'} start: ${playerText(player)}. Kliknij miejsce na mapie.`);
    document.querySelector('#map').style.cursor = 'crosshair';
    describe();
    render();
  }

  function disarm() {
    if (ui.arming === null) return false;
    ui.arming = null;
    ctx.disarm();
    document.querySelector('#map').style.cursor = 'default';
    ctx.setMouse(SELECT_MOUSE);
    render();
    return true;
  }

  const interaction = {
    cursor: 'default',
    move(point) {
      if (ui.arming === null) return void (document.querySelector('#map').style.cursor = ctx.marks.hit(point) === null ? 'default' : 'pointer');
      describe();
    },
    down(point) {
      if (ui.arming === null) return void ctx.followHit(ctx.marks.hit(point));
      const player = playerOf(ui.arming);
      const reason = refusal(point.node, player);
      if (reason !== null) return toast(`Tu nie da się postawić startu: ${reason}.`);
      const moved = player.start !== null;
      change(`start gracza ${player.n}`, () => (player.start = { ...point.node }), 'players');
      ctx.hintDone();
      // The tool walks on to the next player who still has no start.
      const next = moved ? undefined : project.players.find((other) => other.start === null);
      if (next !== undefined) return arm(next.n);
      disarm();
      if (!moved) toast('Wszyscy gracze mają już miejsce startu.');
    },
    cancel: disarm,
    draw({ ctx: canvas, zoom }) {
      const player = playerOf(ui.arming);
      if (player === undefined || !view.hover?.node) return;
      const node = view.hover.node;
      const { x, y } = view.toScreen(nodeWorld(node.x, node.y));
      const reason = refusal(node, player);
      const shape = kitShape(player);
      const colour = reason === null ? player.colour : REFUSED;
      hexagon(canvas, x, y, shape.ring * zoom);
      canvas.fillStyle = reason === null ? `${player.colour}22` : '#ff8f7a1f';
      canvas.fill();
      outline(canvas, colour, 2, [8, 5]);
      hexagon(canvas, x, y, shape.footprint * zoom);
      canvas.fillStyle = reason === null ? `${player.colour}99` : '#b3261e99';
      canvas.fill();
      outline(canvas, reason === null ? GOLD : REFUSED, 2);
      if (reason !== null) {
        canvas.beginPath();
        canvas.moveTo(x - CROSS_ARM_PX, y - CROSS_ARM_PX);
        canvas.lineTo(x + CROSS_ARM_PX, y + CROSS_ARM_PX);
        canvas.moveTo(x + CROSS_ARM_PX, y - CROSS_ARM_PX);
        canvas.lineTo(x - CROSS_ARM_PX, y + CROSS_ARM_PX);
        outline(canvas, '#fff', 3);
      }
      tag(canvas, reason === null ? `Start: ${playerLabel(player)} · ${node.x}, ${node.y}` : `Nie tutaj: ${reason}`, x, y + shape.ring * zoom * RING_ROW_PX + TAG_GAP_PX, reason === null ? '#fff6de' : '#ffd2c8');
    },
  };

  // The selected start shows what it covers: the footprint solid, the buildable ring dashed.
  view.addPainter(({ ctx: canvas, zoom }) => {
    if (ctx.stage() !== 'players') return;
    const player = playerOf(ui.selected);
    if (player === undefined || player.start === null) return;
    const { x, y } = view.toScreen(nodeWorld(player.start.x, player.start.y));
    const shape = kitShape(player);
    hexagon(canvas, x, y, shape.ring * zoom);
    outline(canvas, GOLD, 1.5, [8, 5]);
    hexagon(canvas, x, y, shape.footprint * zoom);
    outline(canvas, GOLD, 2);
  });

  return { interaction, arm, disarm, refusal, selectMouse: SELECT_MOUSE };
}
