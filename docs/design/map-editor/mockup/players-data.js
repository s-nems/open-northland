// Mock content of the Players stage: what a start holds, the room settings and the sentence table of
// the computer plan (../RULES.md section 6). Names of professions, buildings and goods are the game's.

import { registerEntries } from './rules-catalog.js';

export const KIT_CUSTOM = 'wlasny';
// `footprint` and `ring` are in hexes: the ground the start itself covers, and the ring around it
// that should stay free for the first buildings.
export const KITS = {
  skromny: { label: 'Skromny', note: 'Kwatera główna i garstka ludzi.', footprint: 3, ring: 12, people: { Cywil: 4, Tragarz: 2, Budowniczy: 1 }, houses: ['Kwatera główna'], stock: { Drewno: 20, Kamień: 10, Żywność: 20 } },
  zwykly: { label: 'Zwykły', note: 'Jak na mapach z gry.', footprint: 4, ring: 14, people: { Cywil: 8, Tragarz: 4, Budowniczy: 2, Zbieracz: 2 }, houses: ['Kwatera główna'], stock: { Drewno: 40, Kamień: 20, Glina: 10, Żywność: 40, 'Drewniane narzędzie': 4 } },
  bogaty: { label: 'Bogaty', note: 'Gotowa mała osada.', footprint: 5, ring: 16, people: { Cywil: 12, Tragarz: 6, Budowniczy: 3, Zbieracz: 4, Włócznik: 4 }, houses: ['Kwatera główna', 'Dom (poziom 1)', 'Magazyn (poziom 1)'], stock: { Drewno: 80, Kamień: 40, Glina: 20, Żelazo: 10, Żywność: 80, 'Drewniane narzędzie': 8, Moneta: 20 } },
};
export const START_JOBS = ['Cywil', 'Tragarz', 'Budowniczy', 'Zbieracz', 'Cieśla', 'Kamieniarz', 'Farmer', 'Rybak', 'Myśliwy', 'Zwiadowca', 'Kupiec', 'Włócznik', 'Miecznik', 'Łucznik'];
export const START_HOUSES = ['Kwatera główna', 'Dom (poziom 1)', 'Magazyn (poziom 1)', 'Studnia', 'Farma', 'Warsztat ciesielski (poziom 1)', 'Koszary', 'Wieża obronna (poziom 1)'];
export const START_GOODS = ['Drewno', 'Kłoda', 'Kamień', 'Glina', 'Żelazo', 'Złoto', 'Żywność', 'Chleb', 'Ryba', 'Moneta', 'Drewniane narzędzie', 'Żelazne narzędzie', 'Drewniana włócznia', 'Krótki łuk'];
export const MAX_PEOPLE_PER_JOB = 99;
export const MAX_STOCK = 999;
export const STOCK_STEP = 5;
// Two starts closer than this cannot both hold their first buildings.
export const MIN_START_GAP_HEXES = 36;
export const SURROUNDINGS_HEXES = 30;
export const PLAYER_COUNTS = [2, 3, 4, 6, 8];
export const MAX_PLAYERS = 20;
export const TEAM_COUNT = 4;

// Papers a seat holds from the start, under the game's own names. `house`: the paper names a building.
// The game acts on these three kinds; the other four only show in the player's list, so a converted
// map keeps them (`kept`) and the editor adds none.
export const PAPERS = [
  { id: 'placeAny', label: 'Umieść wybrany przez ciebie budynek', add: 'Umieść wybrany przez ciebie budynek' },
  { id: 'placeHouse', label: "Umieść '{name}'", add: 'Umieść budynek…', house: true },
  { id: 'placeStockedHouse', label: "Umieść '{name}' i zapełnij jego skład", add: 'Umieść budynek i zapełnij jego skład…', house: true },
  { id: 'indulgence', label: 'Prolongata', kept: true },
];
export const paperOf = (id) => PAPERS.find((paper) => paper.id === id);
export const MAX_PAPERS = 100;
// What a map ban can name. Building index 0 is the headquarters, which a start always has.
export const BAN_KINDS = [
  { id: 'job', label: 'Zawody', items: START_JOBS },
  { id: 'house', label: 'Budynki', items: START_HOUSES.slice(1) },
  { id: 'good', label: 'Wyroby', items: START_GOODS },
];
// The game registers this many trade offers on one map.
export const MAX_OFFERS = 60;
export const DEFAULT_OFFER = { give: 'Drewno', giveAmount: 10, take: 'Żelazo', takeAmount: 2 };
export const MAX_OFFER_AMOUNT = 999;
// Locks of a pair of players, as the diplomacy window obeys them. `kept`: read from a converted map only.
export const PAIR_LOCKS = [
  { id: 'notChangeable', label: 'Gracze nie mogą zmienić tego stosunku', note: 'Okno Dyplomacja pokaże „Zmiana zablokowana przez scenariusz”. Reguła może go nadal zmienić.' },
  { id: 'hide', label: 'Ukryj tę parę w oknie Dyplomacja', note: 'Żaden z dwóch graczy nie widzi drugiego na liście plemion.' },
  { id: 'hideDetails', label: 'Bez przycisków stosunku', note: 'Gracze widzą się na liście, ale bez wyboru stosunku.' },
];

const emptySeat = () => ({ papers: [], bans: { job: [], house: [], good: [] }, offers: [], neverDies: false, hiddenInMenu: false });
// What the demo scenario brings beyond the kit: papers, map bans and one trade offer of a computer seat.
export function seatExtras(player, demo) {
  if (demo !== 'fiord') return emptySeat();
  if (player.n === 0) return { ...emptySeat(), papers: [{ kind: 'placeHouse', house: 'Studnia' }, { kind: 'indulgence' }], bans: { job: ['Miecznik'], house: ['Koszary'], good: [] } };
  if (player.n === 1) return { ...emptySeat(), offers: [{ house: 'Kwatera główna', ...DEFAULT_OFFER }] };
  return emptySeat();
}

export const ATTITUDES = [
  { id: 'przyjazny', sign: 'P' },
  { id: 'neutralny', sign: 'N' },
  { id: 'wrogi', sign: 'W' },
];
export const DEFAULT_ATTITUDE = 'wrogi';

// The room's own settings, with the lobby's words. `open` is "gracze mogą zmienić".
export const ROOM_SETTINGS = [
  { id: 'map', label: 'Mapa', options: ['Klasyczna', 'Rozpoznanie'], note: 'Klasyczna zaczyna się czarna; w Rozpoznaniu cały teren jest znany od początku.' },
  { id: 'fog', label: 'Mgła wojny', options: ['Teren poza zasięgiem wzroku wraca pod mgłę', 'Raz odkryty teren pozostaje widoczny'] },
  { id: 'progression', label: 'Rozwój zawodów', options: ['Przez doświadczenie', 'Wszystkie od początku'] },
  { id: 'alliedVision', label: 'Wspólna mapa sojuszników', options: ['Sojusznicy widzą to samo', 'Każdy widzi swoje'] },
  { id: 'needs', label: 'Potrzeby osadników', options: ['Rosną z czasem', 'Wyłączone'] },
  { id: 'storage', label: 'Pojemność magazynów', options: ['×1', '×2', '×3', '×5'] },
  { id: 'basicYield', label: 'Surowce podstawowe', options: ['×1', '×2', '×3', '×5'], note: 'Mnoży zapas drewna, grzybów, gliny i kamienia na mapie.' },
  { id: 'oreYield', label: 'Złoża', options: ['×2', '×3', '×5'], initial: '×3', note: 'Mnoży zapas żelaza i złota w złożach na mapie.' },
  { id: 'papers', label: 'Papiery', options: ['Włączone', 'Wyłączone'] },
  { id: 'peace', label: 'Czas pokoju', options: ['Wyłączony', '10 min', '20 min', '30 min', '60 min'] },
];
export const defaultRoom = () => Object.fromEntries(ROOM_SETTINGS.map((setting) => [setting.id, { value: setting.initial ?? setting.options[0], open: true }]));

// ---------- the computer plan ----------
export const AI_MODULES = ['surowce', 'drogowskazy', 'domy', 'budowa', 'rozbudowa', 'wojsko', 'drogi'];
export const DEFAULT_UNIT_LIMIT = 80;
export const ALWAYS = 'zawsze';
export const NEVER = 'nigdy';
export const STANCES = ['napastliwa', 'obronna', 'bierna'];
export const AI_CATEGORIES = [
  { id: 'aic', label: 'Warunki komputera' },
  { id: 'ait', label: 'Zadania komputera' },
];
const STICKY = ' [zostaje spełniony, gdy raz był]';
// Conditions the game judges only on every tenth turn of the computer.
export const SLOW_CONDITIONS = new Set(['AC8', 'AC9']);
export const SLOW_PERIOD_SECONDS = 50;
// Tasks whose weights share the free soldiers.
export const WEIGHTED_TASKS = new Set(['AT1', 'AT2']);

export const AI_CONDITIONS = registerEntries(
  [
    ['AC2', 'OnTime', 'aic', 1, `{time} od startu mapy${STICKY}`],
    ['AC3', 'OnTimer', 'aic', 0, 'najpierw przez {time} niespełniony, potem na zmianę: przez {time2} spełniony, przez {time3} nie'],
    ['AC4', 'OnConditions', 'aic', 1, `{pick}: {aicond}, {aicond2}${STICKY}`, ['wszystkie z', 'któryś z', 'jeden z dwóch']],
    ['AC5', 'OnConditions', 'aic', 0, `nie {aicond}${STICKY}`],
    ['AC6', 'OnConditionChangeDelayed', 'aic', 0, '{time} od chwili, gdy warunek {aicond} {pick} być spełniony', ['zaczął', 'przestał']],
    ['AC7', 'OnDiplomacyChange', 'aic', 0, `gracz {player} ma wobec gracza {player2} stosunek {attitude}${STICKY}`],
    ['AC8', 'OnCreatureInRange', 'aic', 1, `ktoś gracza {player} jest w obszarze {area} [tylko wróg] [tylko żołnierz]${STICKY}`],
    ['AC9', 'OnHouseInRange', 'aic', 1, `gracz {player} ma w obszarze {area}: {house} [tylko wróg] [bez placów budowy]${STICKY}`],
    ['AC10', 'OnPlayerSeen', 'aic', 0, `gracz {player} spotkał już gracza {player2}${STICKY}`],
    ['AC11', 'OnPlayerDead', 'aic', 0, `gracz {player} odpadł z gry${STICKY}`],
    ['AC12', 'OnNumberOfSoldiers', 'aic', 1, `gracz {player} ma co najmniej {n} żołnierzy${STICKY}`],
    ['AC13', 'OnExternal', 'aic', 1, `reguły nadały sygnał {signal} [nadany na starcie]${STICKY}`],
  ],
  'ai-condition',
);
export const AI_TASKS = registerEntries(
  [
    ['AT1', 'Defend', 'ait', 1, 'dopóki {aicond}: broń obszaru {area}, od {min} do {max} żołnierzy, waga {weight}'],
    ['AT2', 'Attack', 'ait', 1, 'dopóki {aicond}: atakuj obszar {area}, od {min} do {max} żołnierzy, zbiórka w punkcie {point}, postawa {stance}, waga {weight}'],
    ['AT3', 'CreateCreatures', 'ait', 1, 'gdy {aicond}: ten gracz dostaje: {n} × {job} w punkcie {point} [plemię: {tribe}] [grupa: {people}] [raz]'],
    ['AT4', 'ChangeDiplomacy', 'ait', 0, 'gdy {aicond}: stosunek wobec gracza {player}: {attitude}, raz'],
    ['AT5', 'SelfDestroyPlayer', 'ait', 0, 'gdy {aicond}: ten gracz puszcza wolno wszystkich swoich ludzi, raz'],
  ],
  'ai-task',
);
export const AI_LINE_DEFAULTS = { n: 4, time: 600, pick: 0, min: 2, max: 8, weight: 1 };

export const emptyPlan = () => ({ mapAiOff: false, computerOff: false, modulesOff: [], unitLimit: DEFAULT_UNIT_LIMIT, maxUnits: 0, soldiersArea: null, conds: [], tasks: [] });

// The plan a converted scenario brings for a seat the map steers itself.
export function demoPlan(player) {
  return {
    ...emptyPlan(),
    soldiersArea: 'a1',
    conds: [
      { id: 'k1', name: 'Wróg w wiosce', line: { e: 'AC8', v: { player: 2, area: 'a1', flag0: true } } },
      { id: 'k2', name: 'Po kwadransie', line: { e: 'AC2', v: { time: 900 } } },
      { id: 'k3', name: 'Rozkaz ataku', line: { e: 'AC13', v: { signal: 'Do ataku' } } },
    ],
    tasks: [
      { e: 'AT1', v: { aicond: ALWAYS, area: 'a1', min: 4, max: 10, weight: 2 } },
      { e: 'AT1', v: { aicond: 'Wróg w wiosce', area: 'a2', min: 2, max: 6, weight: 1 } },
      { e: 'AT2', v: { aicond: 'Rozkaz ataku', area: 'a4', min: 6, max: 12, point: 'p3', stance: STANCES[0], weight: 3 } },
      { e: 'AT3', v: { aicond: 'Po kwadransie', n: 6, job: 'Włócznik', point: 'p3', flag0: true } },
      { e: 'AT4', v: { aicond: 'Rozkaz ataku', player: player.n === 1 ? 2 : 0, attitude: 'wrogi' } },
      { raw: 'AI_MainTask_BuildHouse 12 3 40 44' },
    ],
  };
}
