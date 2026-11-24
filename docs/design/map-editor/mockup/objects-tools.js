// What the mouse does on the map with each tool of the Objects stage: "Rozsiej", "Postaw",
// "Zaznacz" and "Gumka". Every finished gesture is one named undo step.

import { plural } from './data.js';
import { openDialog, toast } from './feedback.js';
import { CELL_W, ROW_STEP, cellWorld, fromNode, nodeWorld, toNode, worldNode } from './map-view.js';
import { drawMark } from './objects-map.js';
import { KIND, PRESET, hardProblem, makeObject, siteProblem } from './objects-data.js';
import { usedBy } from './rules-model.js';
import { change, nextId, project } from './state.js';

// Share of brush cells that get an object, by density step 1 to 5, before the category factor.
const DENSITY_SHARE = [0, 0.04, 0.08, 0.14, 0.22, 0.32];
const CATEGORY_FACTOR = { trees: 1, rocks: 0.5, deposits: 0.12, animals: 0.08, fish: 0.1 };
const GROUP_TYPE = { person: 'people', building: 'houses', vehicle: 'vehicles' };
const DRAG_START_PX = 4;
const GOLD = '#ffe9a8';
const REFUSE = '#ff8a7a';

const keyOf = (node) => `${node.x},${node.y}`;
export const groupsOf = (object) => project.groups.filter((group) => group.type === GROUP_TYPE[KIND[object.kind]?.sub] && group.members.some((member) => member.x === object.x && member.y === object.y));
export const estimate = (session) => Math.max(1, Math.round(Math.PI * (session.size / 2) ** 2 * DENSITY_SHARE[session.density] * CATEGORY_FACTOR[PRESET[session.preset].category]));
export const mixOf = (session) => Object.entries(PRESET[session.preset].mix).filter(([label]) => !session.mixOff.has(label));

export function createTools({ ctx, session, map, render, reason }) {
  const { view } = ctx;
  const terrain = view.terrain;
  const occupied = () => new Set(project.objects.map(keyOf));

  function brushOutline(canvas, zoom, size, colour) {
    const cell = view.hover?.cell;
    if (!cell || view.hover.event.buttons > 1) return null;
    const centre = view.toScreen(cellWorld(cell.c, cell.r));
    canvas.beginPath();
    canvas.ellipse(centre.x, centre.y, (size / 2) * CELL_W * zoom, (size / 2) * ROW_STEP * zoom, 0, 0, Math.PI * 2);
    canvas.lineWidth = 3;
    canvas.strokeStyle = '#14110c';
    canvas.stroke();
    canvas.lineWidth = 1.5;
    canvas.strokeStyle = colour;
    canvas.stroke();
    return centre;
  }

  function note(canvas, text, x, y, colour = '#fff6de') {
    canvas.font = '700 12.5px "Alegreya Sans", sans-serif';
    canvas.textAlign = 'center';
    canvas.textBaseline = 'middle';
    const width = canvas.measureText(text).width + 12;
    canvas.fillStyle = '#0f1512f0';
    canvas.fillRect(x - width / 2, y - 10, width, 20);
    canvas.fillStyle = colour;
    canvas.fillText(text, x, y);
  }

  // Erasing or moving something a rule's group holds asks first and names the group.
  function askAboutGroups(objects, verb, proceed) {
    const held = new Map();
    for (const object of objects) for (const group of groupsOf(object)) held.set(group, (held.get(group) ?? 0) + 1);
    if (held.size === 0) return proceed(objects);
    const rows = [...held].map(([group, count]) => {
      const rules = usedBy(`group:${group.id}`).length;
      return `<li><b>Grupa „${group.name}”</b>: ${count} z zaznaczonych, ${rules === 0 ? 'bez reguł' : `${plural(rules, 'używa jej', 'używają jej', 'używa jej')} ${rules} ${plural(rules, 'reguła', 'reguły', 'reguł')}`}</li>`;
    });
    openDialog({
      title: `${verb} obiekty z grup?`,
      subtitle: 'Reguły wskazują te grupy po nazwie.',
      body: `<ul class="re-consequences">${rows.join('')}</ul><p class="ed-note">${verb === 'Usunąć' ? 'Usunięci znikną też z grupy, więc reguły mogą zadziałać inaczej.' : 'Grupa pójdzie za obiektami w nowe miejsce.'} Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Tylko te spoza grup', run: () => proceed(objects.filter((object) => groupsOf(object).length === 0)) }, { label: verb === 'Usunąć' ? 'Usuń wszystkie' : 'Przenieś wszystkie', danger: verb === 'Usunąć', primary: true, run: () => proceed(objects) }],
    });
  }

  function remove(objects) {
    if (objects.length === 0) return;
    askAboutGroups(objects, 'Usunąć', (chosen) => {
      if (chosen.length === 0) return;
      const gone = new Set(chosen.map((object) => object.id));
      const spots = new Set(chosen.map(keyOf));
      change(chosen.length === 1 ? `usunięcie: ${chosen[0].kind}` : `usunięcie obiektów (${chosen.length})`, () => {
        project.objects = project.objects.filter((object) => !gone.has(object.id));
        for (const group of project.groups) group.members = group.members.filter((member) => !spots.has(keyOf(member)));
      }, 'objects');
      for (const id of gone) session.selection.delete(id);
      render();
    });
  }

  // ---------- Rozsiej ----------
  let stroke = null;
  const scatter = {
    cursor: 'crosshair',
    down(point) {
      if (point.cell === null) return;
      if (point.event.altKey) return pickKind(point);
      stroke = { pending: [], visited: new Set(), taken: occupied(), refused: null };
      sow(point.cell);
    },
    move(point) {
      const main = KIND[mixOf(session)[0]?.[0]];
      const check = session.onlyValid ? siteProblem : hardProblem;
      reason(point.cell === null || main === undefined ? null : check(main, terrain, point.cell));
      if (stroke !== null && point.cell !== null) sow(point.cell);
    },
    up() {
      if (stroke === null) return;
      const { pending, refused } = stroke;
      stroke = null;
      if (pending.length > 0) {
        change(`rozsianie: ${session.preset}`, () => project.objects.push(...pending), 'objects');
        ctx.hintDone();
      } else if (refused !== null) toast(`Nic tu nie stanęło: ${refused}.`);
    },
    cancel() {
      if (stroke === null) return false;
      stroke = null;
      return true;
    },
    draw({ ctx: canvas, zoom }) {
      for (const object of stroke?.pending ?? []) {
        const { x, y } = map.screenOf(object);
        drawMark(canvas, object, x, y, zoom, 'ghost');
      }
      const refused = session.reason !== null;
      const centre = brushOutline(canvas, zoom, session.size, refused ? REFUSE : '#fff6de');
      if (centre === null) return;
      const count = estimate(session);
      const text = refused ? session.reason : stroke !== null ? `${stroke.pending.length} ${plural(stroke.pending.length, ...PRESET[session.preset].noun)}` : `około ${count} ${plural(count, ...PRESET[session.preset].noun)}`;
      note(canvas, text, centre.x, centre.y + (session.size / 2) * ROW_STEP * zoom + 16, refused ? REFUSE : '#fff6de');
    },
  };

  function sow(cell) {
    const mix = mixOf(session);
    const total = mix.reduce((sum, [, share]) => sum + share, 0);
    if (total === 0) return;
    const share = DENSITY_SHARE[session.density] * CATEGORY_FACTOR[PRESET[session.preset].category];
    const check = session.onlyValid ? siteProblem : hardProblem;
    for (const index of terrain.brushCells(cell, session.size, 'circle')) {
      if (stroke.visited.has(index)) continue;
      stroke.visited.add(index);
      if (Math.random() >= share) continue;
      let roll = Math.random() * total;
      const label = mix.find(([, part]) => (roll -= part) < 0)?.[0] ?? mix[0][0];
      const spot = { c: index % terrain.size, r: Math.floor(index / terrain.size) };
      const node = toNode(spot.c, spot.r);
      const problem = check(KIND[label], terrain, spot);
      if (problem !== null) stroke.refused = problem;
      else if (!stroke.taken.has(keyOf(node))) {
        stroke.taken.add(keyOf(node));
        stroke.pending.push(makeObject(KIND[label], node, session));
      }
    }
  }

  // ---------- Postaw ----------
  const place = {
    cursor: 'crosshair',
    move: (point) => reason(point.cell === null ? null : siteProblem(KIND[session.kind], terrain, point.cell)),
    down(point) {
      if (point.cell === null) return;
      if (point.event.altKey) return pickKind(point);
      const item = KIND[session.kind];
      const node = toNode(point.cell.c, point.cell.r);
      const problem = siteProblem(item, terrain, point.cell) ?? (occupied().has(keyOf(node)) ? 'to miejsce jest zajęte' : null);
      reason(problem);
      if (problem !== null) return;
      const made = makeObject(item, node, session);
      change(`postawienie: ${item.label}`, () => project.objects.push(made), 'objects');
      ctx.hintDone();
    },
    // The tool stays armed after every click; Esc or the right button puts it down.
    cancel() {
      session.tool = 'select';
      render();
      return true;
    },
    draw({ ctx: canvas, zoom }) {
      const cell = view.hover?.cell;
      if (!cell) return;
      const node = toNode(cell.c, cell.r);
      const { x, y } = view.toScreen(nodeWorld(node.x, node.y));
      const ghost = { category: KIND[session.kind].category, kind: session.kind, owner: KIND[session.kind].ownable ? session.owner : undefined };
      drawMark(canvas, ghost, x, y, Math.max(zoom, 0.6), session.reason === null ? 'ghost' : 'refused');
      if (session.reason !== null) note(canvas, session.reason, x, y + 26, REFUSE);
    },
  };

  // Alt + click takes the kind, owner and amount of the object under the cursor.
  function pickKind(point) {
    const object = map.hitAt(point, view.camera.zoom, true);
    if (object === null) return;
    Object.assign(session, { tool: 'place', category: object.category, kind: object.kind, owner: object.owner ?? null, amount: object.amount ?? session.amount, count: object.count ?? session.count });
    render();
    toast(`Pobrano: ${object.kind}.`);
  }

  // ---------- Zaznacz ----------
  let drag = null;
  const passes = (object) => session.selectFilter === 'all' || object.category === session.selectFilter;
  const selected = () => project.objects.filter((object) => session.selection.has(object.id));
  const shifted = (object, delta) => ({ ...object, x: object.x + delta.x, y: object.y + delta.y });
  const refusal = (objects) => objects.map((object) => hardProblem(KIND[object.kind], terrain, cellOf(object))).find((problem) => problem !== null) ?? null;
  const cellOf = (object) => {
    const cell = fromNode(object.x, object.y);
    return terrain.inside(cell.c, cell.r) ? cell : null;
  };

  const select = {
    cursor: 'default',
    down(point) {
      const node = worldNode(point.world);
      if (session.mode === 'paste') return pasteAt(node);
      const hit = map.hitAt(point, view.camera.zoom, true);
      const add = point.event.shiftKey;
      if (hit !== null && add) session.selection[session.selection.has(hit.id) ? 'delete' : 'add'](hit.id);
      else if (hit !== null && !session.selection.has(hit.id)) session.selection = new Set([hit.id]);
      session.found = null;
      drag = hit === null ? { type: 'rect', from: point.screen, to: point.screen, add } : { type: 'move', from: node, delta: { x: 0, y: 0 }, origin: point.screen, moving: false };
      render();
    },
    move(point) {
      if (session.mode === 'paste') return reason(refusal(session.clipboard.map((object) => shifted(object, worldNode(point.world)))));
      if (drag === null) return void (document.querySelector('#map').style.cursor = map.hitAt(point, view.camera.zoom, true) === null ? 'default' : 'pointer');
      if (drag.type === 'rect') return void (drag.to = point.screen);
      if (!drag.moving && Math.hypot(point.screen.x - drag.origin.x, point.screen.y - drag.origin.y) < DRAG_START_PX) return;
      const node = worldNode(point.world);
      drag.moving = true;
      // Rows of the lattice are staggered: a move by whole cells and an even number of rows keeps
      // every object on a node.
      drag.delta = { x: Math.round((node.x - drag.from.x) / 2) * 2, y: Math.round((node.y - drag.from.y) / 4) * 4 };
      reason(refusal(selected().map((object) => shifted(object, drag.delta))));
    },
    up() {
      const done = drag;
      drag = null;
      if (done === null) return;
      if (done.type === 'rect') {
        const rect = { x0: Math.min(done.from.x, done.to.x), x1: Math.max(done.from.x, done.to.x), y0: Math.min(done.from.y, done.to.y), y1: Math.max(done.from.y, done.to.y) };
        const dragged = rect.x1 - rect.x0 >= DRAG_START_PX || rect.y1 - rect.y0 >= DRAG_START_PX;
        if (!done.add) session.selection = new Set();
        if (dragged) for (const object of map.inRect(rect, passes)) session.selection.add(object.id);
        return render();
      }
      if (!done.moving || (done.delta.x === 0 && done.delta.y === 0)) return;
      if (session.reason !== null) return void (toast(`Nie da się tu przenieść: ${session.reason}.`), reason(null));
      askAboutGroups(selected(), 'Przenieść', (chosen) => moveBy(chosen, done.delta));
    },
    cancel() {
      if (session.mode === 'paste') return (session.mode = null), reason(null), render(), true;
      if (drag !== null) return (drag = null), reason(null), true;
      if (session.selection.size === 0) return false;
      session.selection = new Set();
      render();
      return true;
    },
    draw({ ctx: canvas, zoom }) {
      const state = session.reason === null ? 'ghost' : 'refused';
      if (session.mode === 'paste' && view.hover) {
        const at = worldNode(view.hover.world);
        for (const object of session.clipboard) {
          const { x, y } = view.toScreen(nodeWorld(object.x + at.x, object.y + at.y));
          drawMark(canvas, object, x, y, zoom, state);
        }
        note(canvas, session.reason ?? 'Kliknij, żeby wkleić', view.hover.screen.x, view.hover.screen.y + 30, session.reason ? REFUSE : '#fff6de');
      }
      if (drag?.type === 'move' && drag.moving) {
        for (const object of selected()) {
          const { x, y } = view.toScreen(nodeWorld(object.x + drag.delta.x, object.y + drag.delta.y));
          drawMark(canvas, object, x, y, zoom, state);
        }
      }
      if (drag?.type !== 'rect') return;
      canvas.setLineDash([6, 4]);
      canvas.lineWidth = 2;
      canvas.strokeStyle = GOLD;
      canvas.fillStyle = '#ffe9a822';
      canvas.beginPath();
      canvas.rect(drag.from.x, drag.from.y, drag.to.x - drag.from.x, drag.to.y - drag.from.y);
      canvas.fill();
      canvas.stroke();
      canvas.setLineDash([]);
    },
  };

  function moveBy(objects, delta) {
    if (objects.length === 0) return;
    const ids = new Set(objects.map((object) => object.id));
    const spots = new Map(objects.map((object) => [keyOf(object), object]));
    change(objects.length === 1 ? `przesunięcie: ${objects[0].kind}` : `przesunięcie obiektów (${objects.length})`, () => {
      for (const group of project.groups) for (const member of group.members) if (spots.has(keyOf(member)) && groupsOf(spots.get(keyOf(member))).includes(group)) Object.assign(member, { x: member.x + delta.x, y: member.y + delta.y });
      for (const object of project.objects) if (ids.has(object.id)) Object.assign(object, { x: object.x + delta.x, y: object.y + delta.y });
    }, 'objects');
  }

  // The clipboard keeps positions relative to the middle of the copied set.
  function copy() {
    const objects = selected();
    if (objects.length === 0) return;
    const middle = { x: Math.round(objects.reduce((sum, object) => sum + object.x, 0) / objects.length / 2) * 2, y: Math.round(objects.reduce((sum, object) => sum + object.y, 0) / objects.length / 4) * 4 };
    session.clipboard = objects.map((object) => ({ ...object, x: object.x - middle.x, y: object.y - middle.y }));
    toast(`Skopiowano ${objects.length} ${plural(objects.length, 'obiekt', 'obiekty', 'obiektów')}. Wklej tutaj albo na innej mapie.`);
    render();
  }

  function paste() {
    if (session.clipboard.length === 0) return;
    session.mode = 'paste';
    session.tool = 'select';
    render();
  }

  function pasteAt(node) {
    if (session.reason !== null) return;
    const at = { x: Math.round(node.x / 2) * 2, y: Math.round(node.y / 4) * 4 };
    const copies = session.clipboard.map((object) => ({ ...object, id: nextId('o'), x: object.x + at.x, y: object.y + at.y }));
    change(`wklejenie obiektów (${copies.length})`, () => project.objects.push(...copies), 'objects');
    session.selection = new Set(copies.map((object) => object.id));
  }

  // ---------- Gumka ----------
  let erasing = false;
  const eraseFilter = (object) => session.eraseFilter === 'all' || object.category === session.eraseFilter;
  const erase = {
    cursor: 'crosshair',
    down(point) {
      if (point.cell === null) return;
      erasing = true;
      session.doomed = new Set();
      doom(point.cell);
    },
    move(point) {
      if (erasing && point.cell !== null) doom(point.cell);
    },
    up() {
      if (!erasing) return;
      erasing = false;
      const objects = project.objects.filter((object) => session.doomed.has(object.id));
      session.doomed = new Set();
      remove(objects);
    },
    cancel() {
      if (!erasing) return false;
      erasing = false;
      session.doomed = new Set();
      return true;
    },
    draw: ({ ctx: canvas, zoom }) => void brushOutline(canvas, zoom, session.eraseSize, REFUSE),
  };

  function doom(cell) {
    const cells = new Set(terrain.brushCells(cell, session.eraseSize, 'circle'));
    for (const object of project.objects) {
      const at = fromNode(object.x, object.y);
      if (eraseFilter(object) && cells.has(terrain.index(at.c, at.r))) session.doomed.add(object.id);
    }
  }

  return { interactions: { scatter, place, select, erase }, copy, paste, remove, selected, moveBy, askAboutGroups };
}
