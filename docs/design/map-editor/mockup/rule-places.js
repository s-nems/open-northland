// Named points, areas and groups: their lists, picking them on the map, and which rules use them.

import { playerText, plural } from './data.js';
import { openDialog } from './feedback.js';
import { nodeWorld, worldNode } from './map-view.js';
import { escapeHtml, hexes, lineText, usedBy } from './rules-model.js';
import { edit, select, selectedOf, ui } from './rules-ui.js';
import { bus, groupOf, nextId, orderOf, placeOf, playerOf, project } from './state.js';

const DEFAULT_RANGE = 10;
const MIN_RANGE = 1;
const GROUP_WORDS = { people: ['osoba', 'osoby', 'osób'], houses: ['budynek', 'budynki', 'budynków'], vehicles: ['wehikuł', 'wehikuły', 'wehikułów'] };
const GROUP_TITLES = { people: 'Grupa ludzi', houses: 'Grupa budynków', vehicles: 'Grupa wehikułów' };
const SELECT_MOUSE = 'zaznacza punkt, obszar albo grupę';

// Hex distance on the half-cell lattice, as rule ranges measure it.
const hexDistance = (a, b) => {
  const rows = Math.abs(a.y - b.y) / 2;
  return Math.round(rows + Math.max(0, (Math.abs(a.x - b.x) - rows) / 2));
};

// ---------- what the mouse does on the map pane ----------
export const rulesInteraction = {
  cursor: 'default',
  move(point) {
    const { ctx, pick } = ui;
    if (pick === null) return void (document.querySelector('#map').style.cursor = ctx.marks.hit(point) === null ? 'default' : 'pointer');
    if (pick.kind === 'area' && pick.centre) {
      const range = Math.max(MIN_RANGE, hexDistance(pick.centre, worldNode(point.world)));
      ctx.marks.ring = { ...pick.centre, range };
    }
  },
  down(point) {
    const { ctx, pick } = ui;
    if (pick === null) return void ctx.followHit(ctx.marks.hit(point));
    pick.centre = worldNode(point.world);
    if (pick.kind === 'area') ctx.marks.ring = { ...pick.centre, range: MIN_RANGE };
  },
  // A pick ends when the button is released, so the dialog that follows keeps the keyboard focus.
  up() {
    const { ctx, pick } = ui;
    if (!pick?.centre) return;
    const centre = pick.centre;
    pick.centre = null;
    if (pick.kind === 'member') return pick.done(centre);
    if (pick.kind === 'point') return finishPick(centre);
    // A click without a drag still makes an area, with a default range the author can change.
    finishPick({ ...centre, range: ctx.marks.ring.range <= MIN_RANGE ? DEFAULT_RANGE : ctx.marks.ring.range });
  },
  cancel() {
    if (ui.pick === null) return false;
    cancelPick();
    bus.emit('rules-select');
    return true;
  },
};

export function cancelPick() {
  if (ui.ctx === null) return;
  if (ui.pick !== null) ui.ctx.disarm();
  ui.pick = null;
  ui.ctx.marks.ring = null;
  ui.ctx.setMouse(SELECT_MOUSE);
  document.querySelector('#map').style.cursor = 'default';
  ui.ctx.view.invalidate();
}

// While a pick is armed the map says what the click will do and offers "Anuluj"; in the wide
// layout the pane grows to at least half of the window and goes back afterwards.
function startPick(pick, mouse, banner) {
  ui.pick = pick;
  ui.ctx.arm(banner);
  ui.ctx.setMouse(mouse);
  document.querySelector('#map').style.cursor = 'crosshair';
}

// Arms the map for a new point or area. After the click the author names it; `apply` runs in the
// same undo step, so a slot can take the new place at once.
export function pickPlace(kind, apply = () => {}, purpose = '') {
  const what = kind === 'area' ? 'Kliknij środek obszaru i przeciągnij, żeby ustawić zasięg' : 'Wskaż punkt';
  startPick({ kind, apply }, kind === 'area' ? 'wskazuje środek obszaru, przeciągnięcie ustawia zasięg' : 'wskazuje punkt', purpose === '' ? `${what}.` : `${what} dla: ${purpose}`);
}

function finishPick(position) {
  const { kind, apply } = ui.pick;
  const word = kind === 'area' ? 'obszar' : 'punkt';
  ui.ctx.marks.ring = kind === 'area' ? position : null;
  ui.pick = null;
  ui.ctx.disarm();
  ui.ctx.setMouse(SELECT_MOUSE);
  const count = project.places.filter((place) => place.kind === kind).length + 1;
  openDialog({
    title: kind === 'area' ? 'Nazwij obszar' : 'Nazwij punkt',
    subtitle: kind === 'area' ? `Środek ${position.x}, ${position.y} · zasięg ${hexes(position.range)}` : `Pozycja ${position.x}, ${position.y}`,
    className: 'ed-dialog--narrow',
    body: `<label class="ed-field"><span>Nazwa, po której znajdziesz ${word} w regułach</span><input id="place-name" value="${kind === 'area' ? 'Obszar' : 'Punkt'} ${count}" data-autofocus></label>`,
    actions: [
      { label: 'Anuluj', run: () => ((ui.ctx.marks.ring = null), ui.ctx.view.invalidate()) },
      {
        label: `Dodaj ${word}`,
        primary: true,
        run(box) {
          const place = { id: nextId(kind === 'area' ? 'a' : 'p'), kind, name: box.querySelector('#place-name').value.trim() || `${word} ${count}`, ...position };
          ui.ctx.marks.ring = null;
          edit(`nowy ${word}`, () => {
            project.places.push(place);
            apply(place);
          });
        },
      },
    ],
  });
  document.querySelector('#place-name').select();
}

export function askGroupName(type, apply = () => {}) {
  openDialog({
    title: 'Nowa grupa',
    subtitle: 'Numer grupy w skrypcie edytor nada sam.',
    className: 'ed-dialog--narrow',
    body: '<label class="ed-field"><span>Nazwa grupy</span><input id="group-name" value="Nowa grupa" data-autofocus></label>',
    actions: [
      { label: 'Anuluj' },
      {
        label: 'Dodaj grupę',
        primary: true,
        run(box) {
          const group = { id: nextId('g'), type, name: box.querySelector('#group-name').value.trim() || 'Nowa grupa', player: project.players[0]?.n ?? 0, number: 500 + project.groups.length, members: [] };
          edit('nowa grupa', () => {
            project.groups.push(group);
            apply(group);
          });
        },
      },
    ],
  });
  document.querySelector('#group-name').select();
}

// ---------- lists ----------
const usedCount = (token) => {
  const count = usedBy(token).length;
  return count === 0 ? 'bez reguł' : `${count} ${plural(count, 'reguła', 'reguły', 'reguł')}`;
};

export function renderPlaceTabs(placesBox, groupsBox) {
  const chosenPlace = selectedOf('place');
  const chosenGroup = selectedOf('group');
  const placeRow = (place) => `<li><button type="button" class="ru-item" data-place="${place.id}" aria-current="${place.id === chosenPlace}"><i class="ru-shape" data-kind="${place.kind}"></i><b>${escapeHtml(place.name)}</b><small>${place.x}, ${place.y}${place.kind === 'area' ? ` · zasięg ${hexes(place.range)}` : ''}</small><span>${usedCount(`place:${place.id}`)}</span></button></li>`;
  const list = (kind) => project.places.filter((place) => place.kind === kind).map(placeRow).join('') || '<li class="ed-note">Jeszcze żadnego.</li>';
  placesBox.innerHTML = `<div class="ru-toolrow"><button type="button" class="on-button on-button--primary" data-add="point">Dodaj punkt</button><button type="button" class="on-button on-button--primary" data-add="area">Dodaj obszar</button></div>
    <p class="ed-note">Punkt i obszar wskazujesz na mapie i nazywasz. Reguły wybierają je z listy, a przesunięcie na mapie zmienia wszystkie reguły naraz. Pozycje i zasięgi są w hexach, jednostkach skryptu.</p>
    <h3 class="on-section">Punkty</h3><ul class="ru-items">${list('point')}</ul><h3 class="on-section">Obszary</h3><ul class="ru-items">${list('area')}</ul>`;
  const groupRow = (group) => `<li><button type="button" class="ru-item" data-group="${group.id}" aria-current="${group.id === chosenGroup}"><i class="ru-shape" data-kind="${group.type}" style="--player:${playerOf(group.player)?.colour ?? '#999'}"></i><b>${escapeHtml(group.name)}</b><small>${group.members.length === 0 ? 'pusta na starcie, zapełniają ją reguły' : `na mapie: ${group.members.length} ${plural(group.members.length, ...GROUP_WORDS[group.type])}`}</small><span>${usedCount(`group:${group.id}`)}</span></button></li>`;
  groupsBox.innerHTML = `<div class="ru-toolrow"><button type="button" class="on-button on-button--primary" data-add="people">Dodaj grupę</button></div>
    <p class="ed-note">Grupa to nazwani ludzie, budynki albo wehikuły, których dotyczą reguły. Numery grup ze skryptu są schowane.</p>
    ${Object.keys(GROUP_TITLES).map((type) => `<h3 class="on-section">${GROUP_TITLES[type]}</h3><ul class="ru-items">${project.groups.filter((group) => group.type === type).map(groupRow).join('') || '<li class="ed-note">Jeszcze żadnej.</li>'}</ul>`).join('')}`;
  placesBox.onclick = groupsBox.onclick = (event) => {
    const target = event.target.closest('[data-place], [data-group], [data-add]');
    if (target === null) return;
    const { place, group, add } = target.dataset;
    if (place) {
      select('place', place);
      ui.ctx.view.centreOn(nodeWorld(placeOf(place).x, placeOf(place).y));
    } else if (group) {
      select('group', group);
      const member = groupOf(group).members[0];
      if (member) ui.ctx.view.centreOn(nodeWorld(member.x, member.y));
    } else if (add === 'people') askGroupName('people', (created) => (ui.selected = { type: 'group', id: created.id }));
    else pickPlace(add, (created) => (ui.selected = { type: 'place', id: created.id }));
  };
}

// ---------- details ----------
// Each link carries the piece of the rule that names the thing, so look-alike names can be told apart.
function usedByHtml(token, what) {
  const rules = usedBy(token);
  if (rules.length === 0) return `<p class="ed-note">Żadna reguła nie używa ${what}.</p>`;
  const id = token.split(':')[1];
  const fragment = (rule) => {
    const line = [...rule.conds, ...rule.acts].find((candidate) => Object.values(candidate.v ?? {}).includes(id));
    return line === undefined ? '' : lineText(line, rule);
  };
  return `<p><button type="button" class="on-button" data-show-users="${token}">Pokaż te reguły na liście (${rules.length})</button></p>
    <ul class="ru-usedby">${rules.map((rule) => `<li><button type="button" class="ru-link" data-open="${rule.id}">#${orderOf(rule)} „${escapeHtml(rule.name)}”</button><small>${escapeHtml(fragment(rule))}</small></li>`).join('')}</ul>`;
}

function confirmRemove(title, token, remove) {
  const rules = usedBy(token);
  if (rules.length === 0) return remove();
  openDialog({
    title,
    subtitle: `${rules.length} ${plural(rules.length, 'reguła tego używa', 'reguły tego używają', 'reguł tego używa')}.`,
    body: `<ul class="re-consequences">${rules.slice(0, 8).map((rule) => `<li><b>#${orderOf(rule)} „${escapeHtml(rule.name)}”</b></li>`).join('')}${rules.length > 8 ? `<li>i jeszcze ${rules.length - 8}</li>` : ''}</ul><p class="ed-note">W tych regułach zostaną puste pola. Sprawdzenie pokaże każde z nich. Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
    actions: [{ label: 'Anuluj' }, { label: 'Usuń', danger: true, primary: true, run: remove }],
  });
}

function clearValue(id) {
  for (const rule of project.rules) for (const line of [...rule.conds, ...rule.acts]) for (const key of Object.keys(line.v ?? {})) if (line.v[key] === id) line.v[key] = null;
}

export function renderPlaceDetail(detail, id) {
  const place = placeOf(id);
  if (place === undefined) return false;
  const area = place.kind === 'area';
  const word = area ? 'obszar' : 'punkt';
  const number = (key, label) => `<label class="ed-field"><span>${label}</span><input class="ed-number" type="number" min="0" data-place-field="${key}" value="${place[key]}"></label>`;
  detail.innerHTML = `<article class="re"><header class="re-head"><i class="ru-shape" data-kind="${place.kind}"></i><input class="re-name" data-place-field="name" value="${escapeHtml(place.name)}" aria-label="Nazwa">
      <div class="re-head__actions"><button type="button" class="on-button" data-place-do="repick">Wskaż na mapie od nowa</button><button type="button" class="on-button ed-danger" data-place-do="delete">Usuń</button></div></header>
    <p class="ed-note">${area ? 'Obszar to punkt i zasięg: sześciokąt na mapie. Reguły liczą zasięg razem z brzegiem.' : 'Punkt to jedno miejsce na mapie.'}</p>
    <div class="rpl-fields">${number('x', 'Pozycja x (hexy)')}${number('y', 'Pozycja y (hexy)')}${area ? number('range', 'Zasięg (hexy)') : ''}</div>
    <p class="ed-note">Zmiana liczby od razu rysuje się na mapie. To te same liczby, które widać w skrypcie mapy.</p>
    <h3 class="on-section">Używają go reguły</h3>${usedByHtml(`place:${id}`, `tego ${area ? 'obszaru' : 'punktu'}`)}</article>`;
  detail.oninput = (event) => {
    const key = event.target.dataset.placeField;
    if (key === undefined || key === 'name') return;
    // Drawn while typed; the change becomes an undo step when the field is left.
    ui.ctx.marks.ring = area ? { x: place.x, y: place.y, range: place.range, [key]: Number(event.target.value) } : null;
    ui.ctx.view.invalidate();
  };
  detail.onchange = (event) => {
    const key = event.target.dataset.placeField;
    if (key === undefined) return;
    ui.ctx.marks.ring = null;
    edit(`zmiana: ${word} „${place.name}”`, () => (place[key] = key === 'name' ? event.target.value.trim() || place.name : Number(event.target.value)));
  };
  detail.onclick = (event) => {
    const action = event.target.closest('[data-place-do]')?.dataset.placeDo;
    const open = event.target.closest('[data-open]')?.dataset.open;
    const users = event.target.closest('[data-show-users]')?.dataset.showUsers;
    if (users) ui.showOnly(users);
    if (open) select('rule', open);
    if (action === 'delete') {
      confirmRemove(`Usunąć ${word} „${place.name}”?`, `place:${id}`, () => edit(`usunięcie: ${word}`, () => {
        project.places.splice(project.places.indexOf(place), 1);
        clearValue(id);
        ui.selected = null;
      }));
    }
    if (action === 'repick') {
      startPick({ kind: 'member', done: (node) => (cancelPick(), edit(`przesunięcie: ${word}`, () => Object.assign(place, node))) }, `wskazuje nowe miejsce: ${place.name}`, `Wskaż nowe miejsce: ${word} „${place.name}”. Wszystkie reguły pójdą za nim.`);
    }
  };
  return true;
}

export function renderGroupDetail(detail, id) {
  const group = groupOf(id);
  if (group === undefined) return false;
  const words = GROUP_WORDS[group.type];
  detail.innerHTML = `<article class="re"><header class="re-head"><i class="ru-shape" data-kind="${group.type}" style="--player:${playerOf(group.player)?.colour ?? '#999'}"></i><input class="re-name" data-group-field="name" value="${escapeHtml(group.name)}" aria-label="Nazwa grupy">
      <div class="re-head__actions"><button type="button" class="on-button ed-danger" data-group-do="delete">Usuń</button></div></header>
    ${group.imported ? `<ul class="re-warnings"><li><span>Z oryginalnej mapy: numer ${group.number} noszą tam różne grupy. Rozdziel je na osobne grupy, zanim zmienisz reguły, które ich używają.</span></li></ul>` : ''}
    ${group.neverFilled ? '<ul class="re-warnings"><li><span>Nikt nie trafia do tej grupy: nie ma jej na mapie i nie tworzy jej żadna reguła. Warunek „nie ma nikogo żywego” jest dla niej spełniony od razu.</span></li></ul>' : ''}
    <p class="re-links">${GROUP_TITLES[group.type]}. Na mapie: <b>${group.members.length} ${plural(group.members.length, ...words)}</b>${playerOf(group.player) ? `, ${escapeHtml(playerText(playerOf(group.player)))}` : ''}.</p>
    <div class="ru-toolrow"><button type="button" class="on-button on-button--primary" data-group-do="pick" aria-pressed="${ui.pick?.group === id}">Wskaż na mapie</button><button type="button" class="on-button" data-group-do="clear" ${group.members.length === 0 ? 'disabled' : ''}>Usuń wszystkich z grupy</button></div>
    <p class="ed-note">Klikaj na mapie tych, którzy mają należeć do grupy. Esc kończy. Do grupy trafiają też ci, których stworzy reguła z polem „grupa”.</p>
    <details class="re-advanced"><summary>Dla wprawnych</summary><label class="ed-field"><span>Numer grupy w skrypcie</span><input class="ed-number" type="number" data-group-field="number" value="${group.number}"></label></details>
    <h3 class="on-section">Używają jej reguły</h3>${usedByHtml(`group:${id}`, 'tej grupy')}</article>`;
  detail.oninput = null;
  detail.onchange = (event) => {
    const key = event.target.dataset.groupField;
    if (key !== undefined) edit(`zmiana grupy „${group.name}”`, () => (group[key] = key === 'name' ? event.target.value.trim() || group.name : Number(event.target.value)));
  };
  detail.onclick = (event) => {
    const action = event.target.closest('[data-group-do]')?.dataset.groupDo;
    const open = event.target.closest('[data-open]')?.dataset.open;
    const users = event.target.closest('[data-show-users]')?.dataset.showUsers;
    if (users) ui.showOnly(users);
    if (open) select('rule', open);
    if (action === 'clear') edit('grupa bez ludzi z mapy', () => (group.members = []));
    if (action === 'delete') {
      confirmRemove(`Usunąć grupę „${group.name}”?`, `group:${id}`, () => edit('usunięcie grupy', () => {
        project.groups.splice(project.groups.indexOf(group), 1);
        clearValue(id);
        ui.selected = null;
      }));
    }
    if (action === 'pick') {
      if (ui.pick?.group === id) return cancelPick(), select('group', id);
      startPick({ kind: 'member', group: id, done: (node) => edit(`do grupy „${group.name}”`, () => groupOf(id).members.push(node)) }, `dodaje do grupy „${group.name}”`, `Klikaj tych, którzy mają należeć do grupy „${group.name}”. Esc kończy.`);
      select('group', id);
    }
  };
  return true;
}
