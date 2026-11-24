// "Jak kończy się gra": one line at the top of the Rules stage, with the detail on demand. Some
// choices need rules; the editor writes them into a folder of their own, as ordinary rules, once
// the players exist, and never removes rules the author has edited without asking.

import { formatTime, icon, parseTime, playerText, plural } from './data.js';
import { openDialog, toast } from './feedback.js';
import { LISTS } from './rules-data.js';
import { edit, ui } from './rules-ui.js';
import { bus, nextId, project } from './state.js';

const ENDING_FOLDER = 'ending';
const WIN = 'R12';
const LOSE = 'R13';
const MIN_PLAYERS = 2;

// On a skirmish the first choice is the game's own rule and a time limit has nobody to name as the
// winner, so it is not offered. On a scenario the editor writes both out as rules.
const modes = () => [
  { id: 'rivals', label: project.kind === 'skirmish' ? 'Ostatni na mapie' : 'Zniszczenie wrogów' },
  { id: 'goods', label: 'Towary' },
  { id: 'people', label: 'Mieszkańcy' },
  ...(project.kind === 'scenario' ? [{ id: 'time', label: 'Limit czasu' }] : []),
  { id: 'own', label: 'Własne reguły' },
];
const labelOf = (mode) => modes().find((candidate) => candidate.id === mode)?.label ?? 'Własne reguły';
const writesRules = (mode) => mode === 'time' || (mode === 'rivals' && project.kind === 'scenario');
const hasPlayers = () => project.players.length >= MIN_PLAYERS;
const humanOf = () => project.players.find((player) => player.control === 'Człowiek') ?? project.players[0];
const endingFolders = () => project.folders.filter((folder) => folder.role === ENDING_FOLDER);
const signatureOf = (folder) => JSON.stringify(project.rules.filter((rule) => rule.folder === folder.id).map(({ name, conds, acts, repeat, startsOn, used }) => ({ name, conds, acts, repeat, startsOn, used })));
const isEdited = (folder) => signatureOf(folder) !== folder.signature;

// The current choice as the Players stage shows it in its one line.
export const endingLabel = () => labelOf(project.ending.mode);

export function renderEnding(box) {
  const { ending } = project;
  const human = humanOf();
  const count = (entry) => project.rules.filter((rule) => rule.used && rule.acts.some((line) => line.e === entry)).length;
  const select = (id, items, value) => `<select class="ed-input" data-ending="${id}" aria-label="${id}">${items.map((item) => `<option ${item === value ? 'selected' : ''}>${item}</option>`).join('')}</select>`;
  const waiting = writesRules(ending.mode) && !hasPlayers();
  const wins = count(WIN);
  const noWin = ending.mode === 'own' && project.rules.length > 0 && wins === 0;
  const written = endingFolders()[0];
  const writtenNote = written === undefined ? '' : ` Edytor zapisał to jako zwykłą regułę w folderze „${written.name}”${isEdited(written) ? ', a ty ją potem zmieniłeś' : ''}.`;
  const details = {
    rivals: project.kind === 'skirmish' ? 'Wygrywa ostatni gracz albo ostatnia drużyna na mapie. Gra pilnuje tego sama, więc edytor niczego nie zapisuje.' : `Wygrywa ${human ? playerText(human) : ''}, gdy odpadną wszyscy jego wrogowie.${writtenNote}`,
    goods: `Wygrywa, kto pierwszy zbierze <input class="ed-number" data-ending="n" type="number" min="1" value="${ending.n}" aria-label="Ile"> × ${select('good', LISTS.good, ending.good)}. To wiersz tabeli celów mapy, bez reguł.`,
    people: `Wygrywa, kto pierwszy ma <input class="ed-number" data-ending="n" type="number" min="1" value="${ending.n}" aria-label="Ile"> ${select('who', ['mieszkańców', 'żołnierzy'], ending.who ?? 'mieszkańców')}. To wiersz tabeli celów mapy, bez reguł.`,
    time: `Po <input class="ed-number" data-ending="time" value="${formatTime(ending.time)}" aria-label="Czas"> gry ${human ? playerText(human) : ''} ${select('outcome', ['wygrywa', 'przegrywa'], ending.outcome ?? 'wygrywa')}.${writtenNote}`,
    own: `O wyniku decydują twoje reguły ze skutkami „wygrywa” i „przegrywa”. Teraz: ${wins} ${plural(wins, 'reguła daje', 'reguły dają', 'reguł daje')} wygraną, ${count(LOSE)} porażkę. <button type="button" class="ru-link" data-ending-show>Pokaż je</button>${noWin ? '<b class="ru-warnline">Żadna reguła nie daje wygranej. Gra wczyta mapę, a Sprawdzenie pokaże to jako uwagę.</b>' : ''}`,
  };
  const detail = waiting ? `Najpierw dodaj graczy. Edytor zapisze regułę „${labelOf(ending.mode)}”, gdy będą na mapie. <button type="button" class="on-button" data-action="stage" data-stage="players">Otwórz etap Gracze${icon('arrow')}</button>` : details[ending.mode];
  const state = waiting ? '<span class="ru-ending__state">czeka na graczy</span>' : noWin ? `<span class="ed-mark" data-state="warnings" data-tip="Żadna reguła nie daje wygranej">!</span>` : '';
  box.innerHTML = `<div class="ru-ending__head"><label for="ru-ending-mode" class="ed-label">Jak kończy się gra</label>
      <select class="ed-input" id="ru-ending-mode">${modes().map((mode) => `<option value="${mode.id}" ${mode.id === ending.mode ? 'selected' : ''}>${mode.label}</option>`).join('')}</select>${state}
      <button type="button" class="ru-ending__more" data-ending-toggle aria-expanded="${ui.endingOpen}" aria-controls="ru-ending-detail">${ui.endingOpen ? 'Zwiń' : 'Szczegóły'}${icon('chevron')}</button></div>
    <p class="ru-ending__detail" id="ru-ending-detail" ${ui.endingOpen ? '' : 'hidden'}>${detail}</p>`;
  box.onclick = (event) => {
    if (event.target.closest('[data-ending-toggle]')) {
      ui.endingOpen = !ui.endingOpen;
      renderEnding(box);
      box.querySelector('[data-ending-toggle]').focus();
    }
    if (event.target.closest('[data-ending-show]')) {
      ui.query = 'wygrywa';
      ui.tab = 'rules';
      document.querySelector('#ru-search').value = ui.query;
      bus.emit('rules-select');
    }
  };
  box.onchange = (event) => {
    if (event.target.id === 'ru-ending-mode') return chooseEnding(event.target.value);
    const key = event.target.dataset.ending;
    if (key === undefined) return;
    const value = key === 'time' ? (parseTime(event.target.value) ?? ending.time) : key === 'n' ? Number(event.target.value) : event.target.value;
    chooseEnding(ending.mode, { [key]: value });
  };
}

// A choice or one of its numbers changed. Rules the last choice wrote are replaced when nobody
// touched them; rules the author edited stay or go only by the author's word.
function chooseEnding(mode, values = {}) {
  const edited = endingFolders().filter(isEdited);
  const apply = (keep) => {
    const replaced = endingFolders().filter((folder) => !keep && !isEdited(folder)).map((folder) => folder.name);
    edit('zmiana zakończenia gry', () => {
      Object.assign(project.ending, values);
      applyEnding(mode, keep);
    });
    ui.endingOpen = true;
    bus.emit('rules');
    if (replaced.length > 0 && replaced[0] !== labelOf(mode)) toast(`Folder „${replaced[0]}” zniknął razem z poprzednim zakończeniem.`, { label: 'Cofnij', run: () => document.querySelector('#undo').click() });
  };
  if (edited.length === 0) return apply(false);
  const rules = project.rules.filter((rule) => rule.folder === edited[0].id).length;
  openDialog({
    title: `Co zrobić z regułami w folderze „${edited[0].name}”?`,
    subtitle: `Edytor zapisał je dla poprzedniego zakończenia, a ty je potem zmieniłeś (${rules} ${plural(rules, 'reguła', 'reguły', 'reguł')}).`,
    body: '<p>Możesz je zostawić jako własne reguły: zostaną na liście i będą działać dalej, obok nowego zakończenia. Albo usunąć je razem z poprzednim zakończeniem. Cofnij (Ctrl + Z) przywraca wszystko.</p>',
    actions: [{ label: 'Anuluj', run: () => bus.emit('rules') }, { label: 'Usuń te reguły', danger: true, run: () => apply(false) }, { label: 'Zostaw jako moje reguły', primary: true, run: () => apply(true) }],
  });
}

// Writes what the choice needs. With `keep`, folders of the last choice become the author's own.
function applyEnding(mode, keep = false) {
  const { ending } = project;
  ending.mode = mode;
  const old = endingFolders();
  if (keep) for (const folder of old) delete folder.role;
  else {
    const ids = old.map((folder) => folder.id);
    project.folders = project.folders.filter((folder) => !ids.includes(folder.id));
    project.rules = project.rules.filter((rule) => !ids.includes(rule.folder));
  }
  if (!writesRules(mode) || !hasPlayers()) return;
  const human = humanOf().n;
  const base = { used: true, startsOn: true, repeat: false, pause: null, quorum: 'all', goal: null, note: 'Zapisane przez „Jak kończy się gra”.' };
  let written;
  if (mode === 'rivals') {
    const enemies = project.players.filter((player) => player.n !== human);
    written = { name: 'Zniszczenie wrogów', conds: enemies.map((player) => ({ e: 'G21', v: { player: player.n } })), acts: [{ e: WIN, v: { player: human } }] };
  } else {
    const loses = ending.outcome === 'przegrywa';
    written = { name: 'Limit czasu', conds: [{ e: 'G28', v: { time: ending.time } }], acts: [{ e: loses ? LOSE : WIN, v: { player: human } }, ...(loses ? [{ e: 'R39', v: {} }] : [])] };
  }
  const folder = { id: nextId('f'), name: written.name, open: true, role: ENDING_FOLDER };
  project.folders.unshift(folder);
  project.rules.unshift({ ...base, ...written, id: nextId('r'), folder: folder.id });
  folder.signature = signatureOf(folder);
}

// Called when the author comes back to Rules: a choice that waited for players is written now.
export function writePendingEnding() {
  if (!writesRules(project.ending.mode) || !hasPlayers() || endingFolders().length > 0) return;
  edit('reguła zakończenia gry', () => applyEnding(project.ending.mode));
  toast(`Na mapie są już gracze, więc edytor zapisał regułę w folderze „${endingFolders()[0].name}”.`);
}
