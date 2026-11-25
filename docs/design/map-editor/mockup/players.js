// The Players stage: the roster numbered from 0, the first-use question, the tabs for teams and
// room settings, and the way into the two tables (computer plan, start comparison).

import { CONTROLS, CONTROL_CLOSED, CONTROL_OPEN, TRIBES, TRIBE_OPEN, icon, playerText, plural } from './data.js';
import { openDialog, toast } from './feedback.js';
import { nodeWorld } from './map-view.js';
import { handleCompare, renderCompare } from './players-compare.js';
import { KITS, MAX_PLAYERS, PLAYER_COUNTS, TEAM_COUNT, defaultRoom, demoPlan, emptyPlan, seatExtras } from './players-data.js';
import { handleKit, renderKit } from './players-kit.js';
import { handlePlan, renderPlan } from './players-plan.js';
import { closedRowNote, isClosed, seatsLine, unitCount, unitWords } from './players-seat.js';
import { createStartTool } from './players-start.js';
import { handleTeams, renderRoom, renderTeams } from './players-teams.js';
import { registerProblems } from './problems.js';
import { endingLabel } from './rule-ending.js';
import { ENTRY, kindOfSlot } from './rules-catalog.js';
import { escapeHtml, usedBy } from './rules-model.js';
import { addPlayer, bus, change, orderOf, playerOf, project } from './state.js';

const TABS = [
  ['starts', 'Gracze i starty'],
  ['teams', 'Drużyny i stosunki'],
  ['room', 'Ustawienia pokoju'],
];
const HUMAN = 'Człowiek';
const COMPUTER = 'Komputer';
const SHOWN_RULES = 8;

export function setupPlayers(ctx) {
  const root = document.querySelector('#players-stage');
  // `view`: list, plan or compare. `arming`: the player whose start the next map click places.
  const ui = { tab: 'starts', selected: null, arming: null, view: 'list', pair: null, planPlayer: null, previousTint: null, ctx };
  const tool = createStartTool(ctx, ui, render);
  const active = () => ctx.stage() === 'players';
  let shownScreen = '';

  // ---------- model defaults: a player made elsewhere gets what a start holds ----------
  function fillDefaults() {
    if (Object.keys(project.room).length === 0) project.room = defaultRoom();
    for (const player of project.players) {
      const kit = KITS[player.kit] ?? KITS.zwykly;
      player.people ??= { ...kit.people };
      player.houses ??= [...kit.houses];
      player.stock ??= { ...kit.stock };
      player.plan ??= project.demo === 'fiord' && player.control === 'AI mapy' ? demoPlan(player) : emptyPlan();
      if (player.papers === undefined) Object.assign(player, seatExtras(player, project.demo));
    }
  }

  // ---------- list ----------
  // „Zamknięte” is offered on both kinds, last.
  const controlsOf = () => (project.kind === 'scenario' ? CONTROLS.filter((control) => control !== CONTROL_OPEN) : CONTROLS.filter((control) => control !== HUMAN));
  const tribesOf = () => (project.kind === 'scenario' ? TRIBES : [TRIBE_OPEN, ...TRIBES]);
  const options = (items, value) => items.map((item) => `<option ${item === value ? 'selected' : ''}>${item}</option>`).join('');
  const teamOptions = (team) => `<option value="" ${team === null ? 'selected' : ''}>bez drużyny</option>${Array.from({ length: TEAM_COUNT }, (_, index) => `<option value="${index + 1}" ${team === index + 1 ? 'selected' : ''}>Drużyna ${index + 1}</option>`).join('')}`;

  function rowHtml(player) {
    const arming = ui.arming === player.n;
    const closed = isClosed(player);
    const start = closed
      ? `<button type="button" class="pl-startok" data-do="show" data-fid="show-${player.n}" data-tip="${player.start === null ? 'Zamknięty gracz nie potrzebuje startu' : 'Start jest zapisany, ale ukryty na mapie. Kliknij, aby pokazać miejsce'}">${player.start === null ? 'bez startu' : `start ${player.start.x}, ${player.start.y} · ukryty`}</button>`
      : player.start === null
      ? `<button type="button" class="on-button ${arming ? '' : 'on-button--primary'} pl-startbutton" data-do="start" data-fid="start-${player.n}" aria-pressed="${arming}">${arming ? 'Kliknij na mapie…' : 'Postaw start'}</button>`
      : `<button type="button" class="pl-startok" data-do="show" data-fid="show-${player.n}" data-tip="Start ustawiony. Kliknij, aby pokazać go na mapie">${icon('check')}start ${player.start.x}, ${player.start.y}</button>`;
    return `<li class="pl-row" data-player="${player.n}" ${closed ? 'data-closed' : ''} ${ui.selected === player.n ? 'aria-current="true"' : ''}>
      <button type="button" class="pl-number" data-do="select" data-fid="pick-${player.n}" style="--player:${player.colour}" aria-label="Gracz ${player.n}, kolor ${player.colourName}${closed ? ', zamknięty' : ''}" data-tip="Numer gracza w skrypcie: ${player.n}. Kolor w lobby: ${player.colourName}${closed ? '. Gracz zamknięty' : ''}">${player.n}</button>
      <input class="pl-name" data-field="name" data-fid="name-${player.n}" value="${escapeHtml(player.name ?? '')}" placeholder="${player.colourName} (bez nazwy)" aria-label="Nazwa gracza ${player.n}">
      ${start}
      <button type="button" class="pl-remove" data-do="delete" data-fid="delete-${player.n}" aria-label="Usuń gracza ${player.n}" data-tip="Usuń gracza ${player.n}">${icon('close')}</button>
      <div class="pl-row__selects">
        <select class="ed-input" data-field="tribe" data-fid="tribe-${player.n}" aria-label="Plemię gracza ${player.n}" data-tip="Plemię">${options(tribesOf(), player.tribe)}</select>
        <select class="ed-input" data-field="control" data-fid="control-${player.n}" aria-label="Sterowanie gracza ${player.n}" data-tip="Kto steruje graczem">${options(controlsOf(), player.control)}</select>
        <select class="ed-input" data-field="team" data-fid="team-${player.n}" aria-label="Drużyna gracza ${player.n}" data-tip="Drużyna">${teamOptions(player.team)}</select>
      </div>${closed ? closedRowNote(player) : ''}</li>`;
  }

  function listHtml() {
    if (project.players.length === 0) {
      return `<div class="pl-question"><h3>Ilu graczy?</h3>
        <div class="pl-counts">${PLAYER_COUNTS.map((count) => `<button type="button" class="ed-tool" data-count="${count}" data-fid="count-${count}"><b>${count}</b></button>`).join('')}</div>
        <p class="ed-note">Jedno kliknięcie tworzy graczy w kolorach z lobby. Potem klikasz na mapie miejsce startu każdego po kolei. Liczbę graczy zmienisz później.</p>
        <p class="ed-note">${project.kind === 'skirmish' ? 'W potyczce o tym, kto gra którym graczem i jakim plemieniem, decyduje pokój.' : 'W scenariuszu pierwszy gracz dostaje sterowanie „Człowiek”, pozostali „Komputer”. Zmienisz to na liście.'}</p></div>`;
    }
    const rows = [];
    const last = project.players.at(-1).n;
    for (let n = 0; n <= last; n++) {
      const player = playerOf(n);
      rows.push(player ? rowHtml(player) : `<li class="pl-gap">Numer ${n} jest wolny. Numery się nie zmieniają.</li>`);
    }
    const missing = project.players.filter((player) => player.start === null && !isClosed(player)).length;
    const selected = playerOf(ui.selected);
    return `<ul class="pl-list">${rows.join('')}</ul>
      <div class="pl-listfoot"><button type="button" class="on-button" data-do="add" data-fid="add" ${project.players.length >= MAX_PLAYERS ? 'disabled' : ''}>${icon('plus')}Dodaj gracza</button>
        <button type="button" class="on-button" data-do="compare" data-fid="compare">Porównanie startów</button></div>
      <p class="ed-note">${missing === 0 ? 'Wszyscy mają miejsce startu.' : `Bez miejsca startu: ${missing} ${plural(missing, 'gracz', 'graczy', 'graczy')}. Gra nie wczyta mapy, dopóki ktoś go nie ma.`} ${seatsLine()} Numer na kolorze to numer gracza w skrypcie, liczony od 0.</p>
      ${selected ? renderKit(selected, ui) : '<p class="ed-note pl-pick">Wybierz gracza z listy, żeby ustawić, z czym zaczyna.</p>'}`;
  }

  function panelHtml() {
    const body = ui.tab === 'starts' ? listHtml() : ui.tab === 'teams' ? renderTeams(ui) : renderRoom();
    return `<header class="ed-panel__head"><h2 class="on-window__title on-window__title--compact">Gracze</h2><p class="on-window__subtitle">Kto gra, czym i gdzie zaczyna.</p></header>
      <p class="pl-ending"><span>Jak kończy się gra: <b>${endingLabel()}</b></span><button type="button" class="ru-link" data-do="ending" data-fid="ending">Zmień w Regułach</button></p>
      <nav class="ru-tabs" role="tablist" aria-label="Części etapu Gracze">${TABS.map(([id, label]) => `<button type="button" class="on-tab" role="tab" data-pltab="${id}" data-fid="tab-${id}" aria-selected="${ui.tab === id}">${label}</button>`).join('')}</nav>
      <div class="ed-panel__body pl-body">${body}</div>`;
  }

  function render() {
    const fid = root.contains(document.activeElement) ? document.activeElement.dataset.fid : undefined;
    const screen = `${ui.view}:${ui.tab}`;
    const scroll = screen === shownScreen ? (root.querySelector('.pl-body, .pl-wide__body')?.scrollTop ?? 0) : 0;
    shownScreen = screen;
    if (ui.selected !== null && playerOf(ui.selected) === undefined) ui.selected = null;
    if (ui.view === 'plan' && playerOf(ui.planPlayer) === undefined) ui.view = 'list';
    root.innerHTML = ui.view === 'plan' ? renderPlan(ui) : ui.view === 'compare' ? renderCompare(ui) : panelHtml();
    ctx.marks.currentStart = ui.selected;
    const body = root.querySelector('.pl-body, .pl-wide__body');
    if (body) body.scrollTop = scroll;
    if (fid !== undefined) root.querySelector(`[data-fid="${fid}"]`)?.focus();
    ctx.view.invalidate();
  }

  function setView(next) {
    ui.view = next;
    if (active()) ctx.setLayout(next === 'list' ? 'side' : 'wide');
    render();
  }
  ui.setView = setView;
  ui.render = render;
  ui.armStart = (n) => {
    setView('list');
    ui.tab = 'starts';
    tool.arm(n);
  };

  // ---------- actions ----------
  function createPlayers(count) {
    change(`dodanie graczy (${count})`, () => {
      for (let index = 0; index < count; index++) addPlayer();
      fillDefaults();
    }, 'players');
    ctx.hintDone();
    tool.arm(project.players[0].n);
  }

  function showStart(player) {
    ui.selected = player.n;
    if (player.start !== null) ctx.view.centreOn(nodeWorld(player.start.x, player.start.y));
    render();
  }

  function setControl(player, control) {
    change(`sterowanie gracza ${player.n}`, () => {
      // A scenario has exactly one seat for the person who plays it.
      if (control === HUMAN) for (const other of project.players) if (other.control === HUMAN) other.control = COMPUTER;
      if (control === CONTROL_CLOSED) player.controlBefore = player.control;
      player.control = control;
    }, 'players');
    if (control === CONTROL_CLOSED) {
      if (ui.arming === player.n) tool.disarm();
      bus.emit('objects');
      toast(`${playerText(player)[0].toUpperCase()}${playerText(player).slice(1)} jest zamknięty: nie ma go w grze ani w lobby. Jego jednostki zniknęły z widoku mapy, ale zostają zapisane.`);
    }
    if (project.kind === 'scenario' && !project.players.some((other) => other.control === HUMAN)) toast('Żaden gracz nie ma teraz sterowania „Człowiek”. Scenariusz potrzebuje jednego.');
  }

  function removePlayer(player) {
    const rules = usedBy(`player:${player.n}`);
    const remove = () => {
      change(`usunięcie gracza ${player.n}`, () => {
        project.players.splice(project.players.indexOf(player), 1);
        for (const key of Object.keys(project.attitudes)) if (key.split(/[>|:]/).slice(0, 2).includes(String(player.n))) delete project.attitudes[key];
        for (const rule of project.rules) for (const line of [...rule.conds, ...rule.acts]) for (const slot of line.raw === undefined ? ENTRY[line.e].slots : []) if (kindOfSlot(slot) === 'player' && line.v[slot] === player.n) line.v[slot] = null;
      }, 'players');
      bus.emit('rules');
      toast(`Usunięto gracza ${player.n}. Numery pozostałych graczy się nie zmieniają.`);
    };
    if (rules.length === 0) return remove();
    openDialog({
      title: `Usunąć: ${playerText(player)}?`,
      subtitle: `${rules.length} ${plural(rules.length, 'reguła go używa', 'reguły go używają', 'reguł go używa')}.`,
      body: `<ul class="re-consequences">${rules.slice(0, SHOWN_RULES).map((rule) => `<li><b>#${orderOf(rule)} „${escapeHtml(rule.name)}”</b></li>`).join('')}${rules.length > SHOWN_RULES ? `<li>i jeszcze ${rules.length - SHOWN_RULES}</li>` : ''}</ul>
        <p class="ed-note">W tych regułach zostaną puste pola, a Sprawdzenie pokaże każde z nich. Numery pozostałych graczy się nie zmieniają: numer ${player.n} zostanie wolny. Cofnij (Ctrl + Z) przywraca wszystko.</p>`,
      actions: [{ label: 'Anuluj' }, { label: 'Usuń gracza', danger: true, primary: true, run: remove }],
    });
  }

  root.addEventListener('click', (event) => {
    if (handleKit(event, ui) || handleTeams(event, ui) || handlePlan(event, ui) || handleCompare(event, ui)) return;
    const tab = event.target.closest('[data-pltab]');
    if (tab) return void ((ui.tab = tab.dataset.pltab), tool.disarm(), render());
    const count = event.target.closest('[data-count]');
    if (count) return createPlayers(Number(count.dataset.count));
    const row = event.target.closest('[data-player]');
    const player = row ? playerOf(Number(row.dataset.player)) : undefined;
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'ending') return ctx.setStage('rules', { focus: 'ending' });
    if (action === 'add') {
      let added;
      change('dodanie gracza', () => ((added = addPlayer()), fillDefaults()), 'players');
      return tool.arm(added.n);
    }
    if (action === 'compare') return setView('compare');
    if (action === 'back') return setView('list');
    if (action === 'plan') return void ((ui.planPlayer = ui.selected), setView('plan'));
    if (player === undefined) return;
    if ((action === 'start' || action === 'restart') && isClosed(player)) return;
    if (action === 'start' || action === 'restart') return ui.arming === player.n ? tool.disarm() : ui.armStart(player.n);
    if (action === 'delete') return removePlayer(player);
    if (action === 'show' || action === 'select' || !event.target.closest('input, select, button')) showStart(player);
  });

  root.addEventListener('change', (event) => {
    if (handleKit(event, ui) || handleTeams(event, ui) || handlePlan(event, ui)) return;
    const row = event.target.closest('[data-player]');
    const field = event.target.dataset.field;
    if (row === null || field === undefined) return;
    const player = playerOf(Number(row.dataset.player));
    const value = event.target.value;
    if (field === 'name') change(`nazwa gracza ${player.n}`, () => (player.name = value.trim() || null), 'players');
    if (field === 'tribe') change(`plemię gracza ${player.n}`, () => (player.tribe = value), 'players');
    if (field === 'team') change(`drużyna gracza ${player.n}`, () => (player.team = value === '' ? null : Number(value)), 'players');
    if (field === 'control') setControl(player, value);
  });

  // ---------- what Check hears about closed seats ----------
  registerProblems(() => project.players.filter((player) => isClosed(player) && player.people !== undefined).flatMap((player) => {
    const name = `${playerText(player)[0].toUpperCase()}${playerText(player).slice(1)}`;
    const focus = { player: player.n, control: 'row' };
    const rows = [];
    const units = unitCount(player);
    if (units > 0) rows.push({ key: `closed-units-${player.n}`, level: 'warning', stage: 'players', text: `${name} jest zamknięty, a ma na mapie: ${unitWords(units)}. Nic z tego nie powstanie w grze.`, action: 'Pokaż gracza', focus });
    const rules = usedBy(`player:${player.n}`).length;
    if (rules > 0) rows.push({ key: `closed-rules-${player.n}`, level: 'warning', stage: 'players', text: `${name} jest zamknięty, a ${plural(rules, 'używa', 'używają', 'używa')} go ${rules} ${plural(rules, 'reguła', 'reguły', 'reguł')}. Te reguły nie znajdą jego ludzi ani budynków.`, action: 'Pokaż gracza', focus });
    return rows;
  }));

  bus.on('project', () => {
    fillDefaults();
    Object.assign(ui, { tab: 'starts', selected: null, arming: null, view: 'list', pair: null, planPlayer: null });
    render();
  });
  bus.on('players', () => (fillDefaults(), render()));
  // What a seat owns shows or hides with its control.
  bus.on('players', () => ctx.view.invalidate());
  bus.on('rules', () => active() && render());

  return {
    activate() {
      ui.previousTint = ctx.view.layers.tint;
      ctx.setTint('starts');
      if (ui.view !== 'list') ctx.setLayout('wide');
      ctx.view.setInteraction(tool.interaction);
      ctx.setMouse(tool.selectMouse);
      render();
    },
    deactivate() {
      tool.disarm();
      ctx.setTint(ui.previousTint);
      ctx.marks.currentStart = null;
    },
    // From Check: { control: 'count' } or { player, control: 'start' }.
    focus(what) {
      if (ui.view !== 'list') setView('list');
      ui.tab = 'starts';
      if (what.control === 'row' && playerOf(what.player) !== undefined) {
        ui.selected = what.player;
        render();
        const row = root.querySelector(`[data-player="${what.player}"]`);
        row?.scrollIntoView({ block: 'center' });
        return row?.querySelector('[data-field="control"]')?.focus();
      }
      if (what.control === 'start' && playerOf(what.player) !== undefined) {
        tool.arm(what.player);
        const button = root.querySelector(`[data-fid="start-${what.player}"]`);
        button?.scrollIntoView({ block: 'center' });
        return button?.focus();
      }
      render();
      (root.querySelector('[data-count]') ?? root.querySelector('[data-do="add"]'))?.focus();
    },
    select(hit) {
      if (hit.type !== 'start') return;
      if (ui.view !== 'list') setView('list');
      ui.tab = 'starts';
      ui.selected = hit.player.n;
      render();
      root.querySelector(`[data-player="${hit.player.n}"]`)?.scrollIntoView({ block: 'nearest' });
    },
    remember: () => ({ tab: ui.tab, selected: ui.selected, view: ui.view, planPlayer: ui.planPlayer }),
    recall(memory) {
      Object.assign(ui, memory);
      setView(ui.view);
    },
  };
}
