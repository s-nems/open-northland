// Changing the map's kind after the „Nowa mapa” dialog: the control of the „Mapa” tab and the
// dialog that says what the new kind changes and what stays.

import { CONTROL_OPEN, MAP_KINDS, playerText, plural } from './data.js';
import { openDialog } from './feedback.js';
import { TOPICS, bus, change, project } from './state.js';

const HUMAN = 'Człowiek';
const COMPUTER = 'Komputer';
const WORDS = { skirmish: 'Potyczka', scenario: 'Scenariusz' };
const HOSTILE = 'wrogi';
const list = (rows) => `<ul class="tx-kindlist">${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`;

export const kindHtml = () => `<h3 class="on-section">Rodzaj mapy</h3>
  <div class="on-segmented tx-kind" role="radiogroup" aria-label="Rodzaj mapy">${MAP_KINDS.map((kind) => `<button type="button" data-kind="${kind.id}" aria-pressed="${project.kind === kind.id}" data-tip="${kind.note}">${kind.label}</button>`).join('')}</div>
  <p class="ed-note">${MAP_KINDS.find((kind) => kind.id === project.kind).note} Rodzaj niczego w edytorze nie blokuje: zmienia to, co edytor podpowiada.</p>`;

// Attitudes a skirmish cannot keep: every pair that is not hostile, team mates aside.
const softPairs = () => Object.entries(project.attitudes).filter(([key, value]) => key.includes('>') && value !== HOSTILE).length;

// What the change does to the map, as sentences, before the author confirms it.
function consequences(to) {
  const { players, ending } = project;
  const open = players.filter((player) => player.control === CONTROL_OPEN);
  const human = players.find((player) => player.control === HUMAN);
  const rows = [];
  if (to === 'scenario') {
    if (open.length > 0) rows.push(`Sterowanie: ${playerText(open[0])} dostaje „Człowiek”${open.length > 1 ? `, ${open.length - 1} ${plural(open.length - 1, 'pozostały', 'pozostali', 'pozostałych')} z „Wybiera pokój” dostaje „Komputer”` : ''}. Scenariusz ma dokładnie jednego człowieka.`);
    if (ending.mode === 'rivals') rows.push('Jak kończy się gra: „Ostatni na mapie” staje się „Pokonaniem rywali”. Edytor zapisze je jako jedną regułę w osobnym folderze.');
    if (ending.mode === 'goods' || ending.mode === 'people') rows.push('Jak kończy się gra: wiersz tabeli celów staje się jedną regułą w osobnym folderze, z tą samą liczbą.');
    rows.push('Mapa znika z listy Multiplayer i zostaje w Wolnej grze. Pokój jej nie otworzy.', 'Pojawia się tabela stosunków. Zaczyna od tego, co wynika z drużyn: wrogi między drużynami.', 'Edytor zaczyna podpowiadać gotowe reguły i odprawę na start.');
  } else {
    if (human !== undefined) rows.push(`Sterowanie: ${playerText(human)} zamiast „Człowiek” dostaje „Wybiera pokój”. „Komputer”, „AI mapy” i „Zamknięte” zostają.`);
    const soft = softPairs();
    if (soft > 0) rows.push(`Stosunki: ${soft} ${plural(soft, 'stosunek inny niż wrogi zostanie ustawiony', 'stosunki inne niż wrogi zostaną ustawione', 'stosunków innych niż wrogi zostanie ustawionych')} na wrogi. W potyczce o stosunkach decydują drużyny, a tabela znika.`);
    if (ending.mode === 'time') rows.push('Jak kończy się gra: „Limit czasu” nie istnieje w potyczce, więc koniec gry zmienia się na „Ostatni na mapie”. Reguły limitu znikają, chyba że je zmieniałeś: wtedy zostają jako zwykłe reguły.');
    if (ending.mode === 'rivals') rows.push('Jak kończy się gra: „Pokonanie rywali” staje się „Ostatnim na mapie”, którego gra pilnuje sama. Zapisana reguła znika, chyba że ją zmieniałeś.');
    if (ending.mode === 'goods' || ending.mode === 'people') rows.push('Jak kończy się gra: reguła staje się wierszem tabeli celów, z tą samą liczbą.');
    rows.push('Mapa trafia też na listę Multiplayer i dostaje ustawienia pokoju.');
  }
  return rows;
}

function apply(to) {
  const { players, ending } = project;
  project.kind = to;
  if (to === 'scenario') {
    let first = true;
    for (const player of players) {
      if (player.control !== CONTROL_OPEN) continue;
      player.control = first ? HUMAN : COMPUTER;
      first = false;
    }
  } else {
    for (const player of players) if (player.control === HUMAN) player.control = CONTROL_OPEN;
    for (const key of Object.keys(project.attitudes)) {
      if (key.includes('>')) project.attitudes[key] = HOSTILE;
      else if (key.endsWith(':split')) delete project.attitudes[key];
    }
    if (ending.mode === 'time') ending.mode = 'rivals';
  }
}

export function askKind(to) {
  if (to === project.kind) return;
  const rules = project.rules.length;
  openDialog({
    title: `Zmienić rodzaj mapy na: ${WORDS[to]}?`,
    body: `<h3 class="ed-label">Zmieni się</h3>${list(consequences(to))}
      <h3 class="ed-label">Zostaje</h3>${list([`Teren, obiekty, gracze z numerami, kolorami i startami, drużyny${rules > 0 ? `, wszystkie reguły (${rules})` : ''}, teksty, odprawy i pliki.`])}
      <p class="ed-note">To jedna zmiana: Cofnij (Ctrl + Z) przywraca poprzedni rodzaj ze wszystkim, co wymieniono wyżej.</p>`,
    actions: [
      { label: 'Anuluj' },
      {
        label: `Zmień na: ${WORDS[to]}`,
        primary: true,
        run() {
          change(`zmiana rodzaju mapy: ${WORDS[to]}`, () => apply(to), 'texts');
          // Every stage reads the kind.
          for (const topic of TOPICS) bus.emit(topic);
        },
      },
    ],
  });
}
