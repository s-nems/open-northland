// "Jak kończy się gra": always the first block of the Rules stage. Some choices need rules; the
// editor writes them into a folder of their own, as ordinary rules.

import { formatTime, parseTime, playerLabel, plural } from './data.js';
import { LISTS } from './rules-data.js';
import { edit, ui } from './rules-ui.js';
import { bus, nextId, project } from './state.js';

const ENDING_FOLDER = 'ending';
const WIN = 'R12';
const LOSE = 'R13';

// On a skirmish the first choice is the game's own rule; on a scenario the editor writes it out.
const modes = () => [
  { id: 'rivals', label: project.kind === 'skirmish' ? 'Ostatni na mapie' : 'Zniszczenie wrogów' },
  { id: 'goods', label: 'Towary' },
  { id: 'people', label: 'Mieszkańcy' },
  { id: 'time', label: 'Limit czasu' },
  { id: 'own', label: 'Własne reguły' },
];

export function renderEnding(box) {
  const { ending } = project;
  const human = project.players.find((player) => player.control === 'Człowiek') ?? project.players[0];
  const count = (entry) => project.rules.filter((rule) => rule.used && rule.acts.some((line) => line.e === entry)).length;
  const select = (id, items, value) => `<select class="ed-input" data-ending="${id}" aria-label="${id}">${items.map((item) => `<option ${item === value ? 'selected' : ''}>${item}</option>`).join('')}</select>`;
  const details = {
    rivals:
      project.kind === 'skirmish'
        ? 'Wygrywa ostatni gracz albo ostatnia drużyna na mapie. Gra pilnuje tego sama, więc edytor niczego nie zapisuje.'
        : `Wygrywa gracz ${human ? playerLabel(human) : '0'}, gdy odpadną wszyscy jego wrogowie. Edytor zapisał to jako zwykłą regułę w folderze „Zniszczenie wrogów”.`,
    goods: `Wygrywa, kto pierwszy zbierze <input class="ed-number" data-ending="n" type="number" min="1" value="${ending.n}" aria-label="Ile"> × ${select('good', LISTS.good, ending.good)}`,
    people: `Wygrywa, kto pierwszy ma <input class="ed-number" data-ending="n" type="number" min="1" value="${ending.n}" aria-label="Ile"> ${select('who', ['mieszkańców', 'żołnierzy'], ending.who ?? 'mieszkańców')}`,
    time: `Po <input class="ed-number" data-ending="time" value="${formatTime(ending.time)}" aria-label="Czas"> gry gracz ${human ? playerLabel(human) : '0'} ${select('outcome', ['wygrywa', 'przegrywa'], ending.outcome ?? 'wygrywa')}. Edytor zapisał to jako regułę w folderze „Limit czasu”.`,
    own: (() => {
      const wins = count(WIN);
      const text = `O wyniku decydują twoje reguły ze skutkami „wygrywa” i „przegrywa”. Teraz: ${wins} ${plural(wins, 'reguła daje', 'reguły dają', 'reguł daje')} wygraną, ${count(LOSE)} porażkę.`;
      return `${text} <button type="button" class="ru-link" data-ending-show>Pokaż je</button>${wins === 0 ? '<b class="ru-warnline">Nikt nie może wygrać. Gra wczyta mapę, ale to trafi do Sprawdzenia.</b>' : ''}`;
    })(),
  };
  box.innerHTML = `<label class="ru-ending__head"><span class="ed-label">Jak kończy się gra</span>
      <select class="ed-input" id="ru-ending-mode" aria-label="Jak kończy się gra">${modes().map((mode) => `<option value="${mode.id}" ${mode.id === ending.mode ? 'selected' : ''}>${mode.label}</option>`).join('')}</select></label>
    <p class="ru-ending__detail">${details[ending.mode]}</p>`;
  box.onclick = (event) => {
    if (event.target.closest('[data-ending-show]')) {
      ui.query = 'wygrywa';
      ui.tab = 'rules';
      document.querySelector('#ru-search').value = ui.query;
      bus.emit('rules-select');
    }
  };
  box.onchange = (event) => {
    if (event.target.id === 'ru-ending-mode') return edit('zmiana zakończenia gry', () => applyEnding(event.target.value));
    const key = event.target.dataset.ending;
    if (key === undefined) return;
    const value = key === 'time' ? (parseTime(event.target.value) ?? ending.time) : key === 'n' ? Number(event.target.value) : event.target.value;
    edit('zmiana zakończenia gry', () => {
      ending[key] = value;
      applyEnding(ending.mode);
    });
  };
}

// Replaces the folder the previous choice wrote with the one the new choice needs.
function applyEnding(mode) {
  const { ending } = project;
  ending.mode = mode;
  const old = project.folders.filter((folder) => folder.role === ENDING_FOLDER).map((folder) => folder.id);
  project.folders = project.folders.filter((folder) => !old.includes(folder.id));
  project.rules = project.rules.filter((rule) => !old.includes(rule.folder));
  const human = project.players.find((player) => player.control === 'Człowiek')?.n ?? 0;
  const base = { used: true, startsOn: true, repeat: false, pause: null, quorum: 'all', goal: null, note: 'Zapisane przez „Jak kończy się gra”.' };
  let written = null;
  if (mode === 'rivals' && project.kind === 'scenario') {
    const enemies = project.players.filter((player) => player.n !== human);
    written = { name: 'Zniszczenie wrogów', conds: enemies.map((player) => ({ e: 'G21', v: { player: player.n } })), acts: [{ e: WIN, v: { player: human } }] };
  }
  if (mode === 'time') {
    const loses = ending.outcome === 'przegrywa';
    written = { name: 'Limit czasu', conds: [{ e: 'G28', v: { time: ending.time } }], acts: [{ e: loses ? LOSE : WIN, v: { player: human } }, ...(loses ? [{ e: 'R39', v: {} }] : [])] };
  }
  if (written === null) return;
  const folder = { id: nextId('f'), name: written.name, open: true, role: ENDING_FOLDER };
  project.folders.unshift(folder);
  project.rules.unshift({ ...base, ...written, id: nextId('r'), folder: folder.id });
}
