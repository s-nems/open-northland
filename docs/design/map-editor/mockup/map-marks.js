// What the map view draws above the terrain: starts, placeholder objects, named points and areas,
// group members, a live range ring and the marker of the chosen problem. Also finds what a click hit.

import { cellWorld, nodeWorld } from './map-view.js';
import { mulberry } from './placeholder-terrain.js';
import { hexes } from './rules-model.js';
import { project } from './state.js';

const TREE_SEED = 77;
const TREES_PER_CELL = 0.012;
const START_SURROUNDINGS_HEXES = 30;
const HIT_RADIUS_PX = 12;
const LABEL_MIN_ZOOM = 0.45;
const OBJECT_MIN_ZOOM = 0.4;
const GOLD = '#ffe9a8';
const INK = '#14110c';
const HEX_CORNERS = [
  [2, 0],
  [1, 2],
  [-1, 2],
  [-2, 0],
  [-1, -2],
  [1, -2],
];

export function setupMarks(view) {
  // `selected` holds ids of places and groups the open rule or list row points at.
  const marks = { showRuleMarks: false, selected: new Set(), ring: null, problem: null, trees: [], hit, refreshObjects };
  view.addPainter(draw);
  return marks;

  function refreshObjects() {
    marks.trees = [];
    if (!project.demo) return;
    const random = mulberry(TREE_SEED);
    const size = view.terrain.size;
    for (let index = 0; index < size * size * TREES_PER_CELL; index++) {
      const c = Math.floor(random() * size);
      const r = Math.floor(random() * size);
      const kind = view.terrain.kindOf(view.terrain.index(c, r));
      if (!kind.blocked && !kind.walkOnly) marks.trees.push({ c, r });
    }
  }

  function draw({ ctx, zoom }) {
    const screenOf = (node) => view.toScreen(nodeWorld(node.x, node.y));
    if (zoom >= OBJECT_MIN_ZOOM) {
      ctx.fillStyle = '#23401f';
      for (const tree of marks.trees) {
        const { x, y } = view.toScreen(cellWorld(tree.c, tree.r));
        const size = 7 * zoom;
        ctx.beginPath();
        ctx.moveTo(x, y - size * 1.6);
        ctx.lineTo(x + size, y + size * 0.4);
        ctx.lineTo(x - size, y + size * 0.4);
        ctx.fill();
      }
    }
    for (const player of project.players) {
      if (player.start === null) continue;
      const { x, y } = view.toScreen(cellWorld(...player.start));
      if (view.layers.tint === 'starts') {
        hexagon(ctx, x, y, START_SURROUNDINGS_HEXES * zoom);
        ctx.fillStyle = `${player.colour}33`;
        ctx.fill();
        stroke(ctx, player.colour, 2, [8, 5]);
      }
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = player.colour;
      ctx.fill();
      stroke(ctx, INK, 2);
      label(ctx, String(player.n), x, y, { size: 13, colour: INK, plain: true });
      if (zoom >= LABEL_MIN_ZOOM) label(ctx, `Start: ${player.name}`, x, y + 22);
    }
    if (marks.showRuleMarks) {
      for (const place of project.places) {
        const chosen = marks.selected.has(place.id);
        const { x, y } = screenOf(place);
        if (place.kind === 'area') {
          hexagon(ctx, x, y, place.range * zoom);
          ctx.fillStyle = chosen ? '#ffe9a833' : '#ffffff14';
          ctx.fill();
          stroke(ctx, chosen ? GOLD : '#f6ecd4', chosen ? 3 : 1.5);
        }
        ctx.beginPath();
        ctx.moveTo(x, y - 7);
        ctx.lineTo(x + 6, y);
        ctx.lineTo(x, y + 7);
        ctx.lineTo(x - 6, y);
        ctx.closePath();
        ctx.fillStyle = chosen ? GOLD : '#f6ecd4';
        ctx.fill();
        stroke(ctx, INK, 1.5);
        if (chosen || zoom >= LABEL_MIN_ZOOM) label(ctx, place.name, x, y - 16, { strong: chosen });
      }
      for (const group of project.groups) {
        const chosen = marks.selected.has(group.id);
        const colour = project.players.find((player) => player.n === group.player)?.colour ?? '#999';
        group.members.forEach((member, index) => {
          const { x, y } = screenOf(member);
          ctx.beginPath();
          if (group.type === 'people') ctx.arc(x, y, 5, 0, Math.PI * 2);
          else ctx.rect(x - 6, y - 6, 12, 12);
          ctx.fillStyle = colour;
          ctx.fill();
          stroke(ctx, chosen ? GOLD : INK, chosen ? 3 : 1.5);
          if (index === 0 && (chosen || zoom >= 1)) label(ctx, group.name, x, y + 16, { strong: chosen });
        });
      }
    }
    if (marks.ring !== null) {
      const { x, y } = screenOf(marks.ring);
      hexagon(ctx, x, y, marks.ring.range * zoom);
      ctx.fillStyle = '#ffe9a826';
      ctx.fill();
      stroke(ctx, GOLD, 2.5, [7, 4]);
      label(ctx, hexes(marks.ring.range), x, y + marks.ring.range * zoom * 19 + 12, { strong: true });
    }
    if (marks.problem !== null) {
      const { x, y } = screenOf(marks.problem);
      for (const radius of [16, 24]) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        stroke(ctx, '#fff', 4);
        stroke(ctx, '#b3261e', 2);
      }
    }
  }

  // The topmost thing under the pointer that belongs to some stage.
  function hit(point) {
    const closeTo = (world) => {
      const screen = view.toScreen(world);
      return Math.hypot(screen.x - point.screen.x, screen.y - point.screen.y) <= HIT_RADIUS_PX;
    };
    for (const player of project.players) {
      if (player.start !== null && closeTo(cellWorld(...player.start))) return { type: 'start', player, stage: 'players', name: `Start: ${player.name}` };
    }
    if (marks.showRuleMarks) {
      for (const group of project.groups) {
        if (group.members.some((member) => closeTo(nodeWorld(member.x, member.y)))) return { type: 'group', group, stage: 'rules', name: group.name };
      }
      for (const place of project.places) {
        if (closeTo(nodeWorld(place.x, place.y))) return { type: 'place', place, stage: 'rules', name: place.name };
      }
    }
    const tree = marks.trees.find((candidate) => closeTo(cellWorld(candidate.c, candidate.r)));
    return tree === undefined ? null : { type: 'object', stage: 'objects', name: 'Drzewo' };
  }
}

// The area a range covers on the half-cell lattice: `radius` is one hex in screen pixels.
function hexagon(ctx, x, y, radius) {
  const unit = nodeWorld(1, 1);
  ctx.beginPath();
  HEX_CORNERS.forEach(([dx, dy], index) => ctx[index === 0 ? 'moveTo' : 'lineTo'](x + dx * unit.x * radius, y + dy * unit.y * radius));
  ctx.closePath();
}

function stroke(ctx, colour, width, dash = []) {
  ctx.setLineDash(dash);
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.setLineDash([]);
}

function label(ctx, text, x, y, { size = 12.5, colour = '#fff6de', plain = false, strong = false } = {}) {
  ctx.font = `700 ${size}px "Alegreya Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!plain) {
    const width = ctx.measureText(text).width + 10;
    ctx.fillStyle = strong ? '#3a2c10f0' : '#0f1512d9';
    ctx.fillRect(x - width / 2, y - 9, width, 18);
    if (strong) {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 1;
      ctx.strokeRect(x - width / 2, y - 9, width, 18);
    }
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}
