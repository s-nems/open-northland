// What the map view draws above the terrain: starts, named points and areas, group members, a live
// range ring and the marker of the chosen problem. Also finds what a click hit. Placed objects are
// drawn and hit-tested by the Objects stage, which registers a tester here.

import { playerLabel } from './data.js';
import { nodeWorld } from './map-view.js';
import { hexes } from './rules-model.js';
import { project, seatClosed } from './state.js';

const START_SURROUNDINGS_HEXES = 30;
const HIT_RADIUS_PX = 12;
export const MIN_TARGET_PX = 12;
const LABEL_MIN_ZOOM = 0.45;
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
  // `testers`: functions (point, zoom) => hit or null, asked after starts, places and groups. A
  // tester must not report a thing drawn smaller than MIN_TARGET_PX: nobody aims at three pixels.
  const testers = [];
  const marks = { showRuleMarks: false, selected: new Set(), ring: null, problem: null, hit, addHitTester: (tester) => testers.push(tester), currentStart: null };
  view.addPainter(draw);
  return marks;

  function draw({ ctx, zoom }) {
    const screenOf = (node) => view.toScreen(nodeWorld(node.x, node.y));
    for (const player of project.players) {
      if (player.start === null) continue;
      const { x, y } = screenOf(player.start);
      // A closed seat's start is saved and not in the match: a hollow dashed mark, no surroundings.
      if (seatClosed(player.n)) {
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.fillStyle = '#0f151299';
        ctx.fill();
        stroke(ctx, marks.currentStart === player.n ? GOLD : '#f6ecd4', 2, [4, 3]);
        label(ctx, String(player.n), x, y, { size: 13, plain: true });
        if (zoom >= LABEL_MIN_ZOOM) label(ctx, `Start: ${playerLabel(player)} (zamknięty)`, x, y + 22);
        continue;
      }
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
      stroke(ctx, marks.currentStart === player.n ? GOLD : INK, marks.currentStart === player.n ? 3 : 2);
      label(ctx, String(player.n), x, y, { size: 13, colour: INK, plain: true });
      if (zoom >= LABEL_MIN_ZOOM) label(ctx, `Start: ${playerLabel(player)}`, x, y + 22);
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
      if (player.start !== null && closeTo(nodeWorld(player.start.x, player.start.y))) return { type: 'start', player, stage: 'players', name: `Start: ${playerLabel(player)}` };
    }
    if (marks.showRuleMarks) {
      for (const group of project.groups) {
        if (group.members.some((member) => closeTo(nodeWorld(member.x, member.y)))) return { type: 'group', group, stage: 'rules', name: group.name };
      }
      for (const place of project.places) {
        if (closeTo(nodeWorld(place.x, place.y))) return { type: 'place', place, stage: 'rules', name: place.name };
      }
    }
    for (const tester of testers) {
      const found = tester(point, view.camera.zoom);
      if (found !== null) return found;
    }
    return null;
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
