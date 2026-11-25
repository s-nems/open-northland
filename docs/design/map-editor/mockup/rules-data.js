// Mock rule content for the demo scenario: the value lists the slots pick from, named points, areas
// and groups, and about 200 rules in 12 folders built from the catalogue with a seeded generator.
// Positions and ranges are in script units (hexes of the half-cell lattice).

import { mulberry } from './placeholder-terrain.js';

const RULES_SEED = 8;

export const LISTS = {
  job: ['Włócznik', 'Miecznik', 'Łucznik', 'Cywil', 'Tragarz', 'Budowniczy', 'Zwiadowca', 'Kupiec', 'Druid'],
  tribe: ['Wiking', 'Frank', 'Bizantyjczyk', 'Saracen', 'Egipcjanin'],
  good: ['Drewno', 'Kłoda', 'Kamień', 'Glina', 'Żelazo', 'Złoto', 'Żywność', 'Chleb', 'Ryba', 'Moneta', 'Żelazne narzędzie', 'Długi miecz', 'Kolczuga', 'Miód pitny'],
  house: ['Kwatera główna', 'Dom', 'Magazyn', 'Koszary', 'Wieża obronna', 'Kuźnia', 'Piekarnia', 'Farma', 'Szkoła', 'Świątynia', 'Mur obronny'],
  species: ['Wilk', 'Niedźwiedź', 'Jeleń', 'Owca', 'Wół'],
  vehicle: ['Statek', 'Statek handlowy', 'Wózek ręczny', 'Zaprzęg', 'Katapulta'],
  attitude: ['przyjazny', 'neutralny', 'wrogi'],
  page: ['Wstęp', 'Frankowie proszą o pomoc', 'Pierwszy atak', 'Zdrada kupców', 'Droga przez przełęcz', 'Zwycięstwo', 'Porażka'],
  tribute: ['Okup za jeńców', 'Cło Franków', 'Zapłata za statek'],
  sound: ['Magic Horn', 'House Crash', 'Stereo Fire Loop', 'Ship Group4 Seagulls'],
  signal: ['Do ataku', 'Wycofaj się'],
  traits: ['stoi na straży', 'postać fabularna', 'napastliwy', 'nie słucha gracza'],
  landscape: ['Głaz', 'Zwalone drzewo', 'Ognisko'],
  submap: ['Jaskinia pod górą'],
  tint: ['ciemniej', 'jaśniej', 'zieleń', 'popiół'],
  chest: ['towary', 'broń', 'mikstury', 'papiery'],
};

export const DEMO_PLACES = [
  { id: 'p1', kind: 'point', name: 'Plaża', x: 52, y: 100 },
  { id: 'p2', kind: 'point', name: 'Przełęcz', x: 150, y: 90 },
  { id: 'p3', kind: 'point', name: 'Brama wioski', x: 170, y: 66 },
  { id: 'p4', kind: 'point', name: 'Stary dąb', x: 96, y: 40 },
  { id: 'p5', kind: 'point', name: 'Przystań', x: 30, y: 150 },
  { id: 'p6', kind: 'point', name: 'Kamienny krąg', x: 200, y: 150 },
  { id: 'p7', kind: 'point', name: 'Obóz najeźdźców', x: 168, y: 184 },
  { id: 'p8', kind: 'point', name: 'Kwatera Eryka', x: 60, y: 68 },
  { id: 'a1', kind: 'area', name: 'Wioska Franków', x: 176, y: 60, range: 16 },
  { id: 'a2', kind: 'area', name: 'Dolina', x: 110, y: 70, range: 24 },
  { id: 'a3', kind: 'area', name: 'Brzeg jeziora', x: 172, y: 132, range: 12 },
  { id: 'a4', kind: 'area', name: 'Pole bitwy', x: 120, y: 140, range: 18 },
  { id: 'a5', kind: 'area', name: 'Kopalnia żelaza', x: 210, y: 100, range: 8 },
  { id: 'a6', kind: 'area', name: 'Zatoka', x: 40, y: 140, range: 14 },
  { id: 'a7', kind: 'area', name: 'Okolice kwatery', x: 60, y: 68, range: 20 },
];

const near = (x, y, count) => Array.from({ length: count }, (_, index) => ({ x: x + (index % 3) * 2 - 2, y: y + Math.floor(index / 3) * 2 }));

// `number` is the script's group number; the interface shows it only in the advanced row.
export const DEMO_GROUPS = [
  { id: 'g1', type: 'people', name: 'Fala północna', player: 2, number: 301, members: [] },
  { id: 'g2', type: 'people', name: 'Fala morska', player: 2, number: 302, members: [] },
  { id: 'g3', type: 'people', name: 'Bjarni', player: 0, number: 10, members: near(64, 74, 1) },
  { id: 'g4', type: 'people', name: 'Straż wioski', player: 1, number: 120, members: near(174, 62, 5) },
  { id: 'g5', type: 'people', name: 'Posłaniec', player: 1, number: 121, members: near(166, 70, 1) },
  { id: 'g6', type: 'people', name: 'Posiłki Franków', player: 1, number: 122, members: [] },
  { id: 'g7', type: 'people', name: 'Zasadzka', player: 2, number: 310, members: near(152, 94, 6) },
  { id: 'g8', type: 'people', name: 'Jeńcy', player: 0, number: 11, members: near(170, 186, 3) },
  { id: 'g9', type: 'people', name: 'Duchy przodków', player: 3, number: 400, members: [], neverFilled: true },
  { id: 'g10', type: 'people', name: 'Grupa 200', player: 1, number: 200, members: near(108, 72, 9), imported: true },
  { id: 'h1', type: 'houses', name: 'Koszary Franków', player: 1, number: 50, members: near(180, 56, 1) },
  { id: 'h2', type: 'houses', name: 'Magazyny Eryka', player: 0, number: 51, members: near(56, 64, 2) },
  { id: 'v1', type: 'vehicles', name: 'Statki najeźdźców', player: 2, number: 60, members: near(34, 156, 2) },
];

const FOLDERS = [
  ['Początek gry', ['opening', 'reveal', 'stances', 'reveal', 'camera', 'info', 'reveal', 'unlock']],
  ['Cele główne', ['buildTask', 'task', 'reach', 'buildTask', 'task', 'reach', 'population', 'task', 'buildTask', 'reach']],
  ['Wygrana i porażka', ['victory', 'heroLost', 'timeLimit', 'quartersLost', 'victory', 'heroLost', 'cleanup', 'cleanup']],
  ['Wioska Franków', repeat(['task', 'reach', 'join', 'unlock', 'info', 'buildTask'], 18)],
  ['Trybuty i handel', repeat(['tributeOpen', 'tributePaid', 'tradeDone', 'info'], 16)],
  ['Fale ataków: północ', repeat(['wave'], 22).concat(['waveLoop', 'cleanup'])],
  ['Fale ataków: morze', repeat(['landing', 'wave'], 19).concat(['waveLoop'])],
  ['Zasadzka na przełęczy', repeat(['ambush', 'reach', 'ambush', 'openPath', 'cleanup'], 14)],
  ['Posiłki i sojusznicy', repeat(['reinforce', 'join', 'stances', 'reveal'], 16)],
  ['Pogoda i nastrój', repeat(['weather', 'sound', 'weather', 'quake'], 12)],
  ['Odblokowania', repeat(['unlock', 'unlockJob', 'unlock', 'unlockGood'], 22)],
  ['Finał', repeat(['reach', 'ambush', 'wave', 'task', 'camera', 'reinforce', 'info', 'cleanup'], 29).concat(['victory'])],
];

function repeat(kinds, count) {
  return Array.from({ length: count }, (_, index) => kinds[index % kinds.length]);
}

export function buildDemoRules() {
  const random = mulberry(RULES_SEED);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = (low, high, step = 1) => low + Math.floor((random() * (high - low)) / step) * step;
  const points = DEMO_PLACES.filter((place) => place.kind === 'point').map((place) => place.id);
  const areas = DEMO_PLACES.filter((place) => place.kind === 'area').map((place) => place.id);
  const soldier = () => pick(LISTS.job.slice(0, 3));
  const cond = (e, v = {}) => ({ e, v });
  const act = cond;
  const folders = [];
  const rules = [];
  let serial = 0;
  const waveCount = {};

  const PATTERNS = {
    opening: () => ({ name: 'Odprawa na start', conds: [cond('G0')], acts: [act('R9', { page: 'Wstęp', flag0: true }), act('R85', { point: 'p8' })], goal: 'Zbuduj osadę nad fiordem i przetrwaj najazd.' }),
    reveal: (ctx) => {
      const area = pick(areas);
      return { name: `Odkryj: ${placeName(area)}`, conds: [ctx.k % 2 === 0 ? cond('G0') : cond('G50', { rule: ctx.prev })], acts: [act('R16', { player: 0, area })] };
    },
    stances: () => {
      const other = between(1, 4);
      const attitude = pick(LISTS.attitude);
      return { name: `Stosunek do gracza ${other}: ${attitude}`, conds: [cond('G28', { time: between(0, 900, 60) })], acts: [act('R19', { player: 0, player2: other, attitude, flag0: true }), act('R45', { pick: 0, player: 0, player2: other })] };
    },
    camera: () => {
      const point = pick(points);
      return { name: `Kamera: ${placeName(point)}`, conds: [cond('G22', { player: 0, area: pick(areas) })], acts: [act('R85', { point }), act('R26', { sound: pick(LISTS.sound), point })] };
    },
    info: () => ({ name: 'Napis na ekranie', conds: [cond('G28', { time: between(60, 1800, 30) })], acts: [act('R73', { player: 0, line: between(1, 6), text: pick(['Zima nadchodzi', 'Frankowie czekają na odpowiedź', 'Na morzu widać żagle']) })] }),
    unlock: () => {
      const house = pick(LISTS.house.slice(3));
      return { name: `Odblokuj: ${house}`, conds: [cond('G31', { player: 0, n: between(10, 60, 5) })], acts: [act('R38', { house, player: 0 })] };
    },
    unlockJob: () => {
      const job = pick(LISTS.job);
      return { name: `Odblokuj zawód: ${job}`, conds: [cond('G3', { player: 0, n: 1, house: pick(LISTS.house) })], acts: [act('R37', { job, player: 0 })] };
    },
    unlockGood: () => {
      const good = pick(LISTS.good.slice(7));
      return { name: `Odblokuj: ${good}`, conds: [cond('G39', { player: 0, good: pick(LISTS.good) })], acts: [act('R43', { good, player: 0 })] };
    },
    buildTask: () => {
      const house = pick(LISTS.house.slice(1, 9));
      const n = between(1, 5);
      return { name: `Cel: ${n} × ${house}`, conds: [cond('G3', { player: 0, n, house })], acts: [act('R41', { n: between(10, 60, 10), good: pick(LISTS.good), player: 0 }), act('R20', { pick: 1, rule: 'self' })], goal: `Zbuduj: ${n} × ${house}.` };
    },
    task: () => {
      const good = pick(LISTS.good);
      const n = between(20, 200, 10);
      const area = pick(areas);
      return { name: `Cel: ${n} × ${good}`, conds: [cond('G54', { player: 0, area, n, good })], acts: [act('R41', { n: between(5, 40, 5), good: pick(LISTS.good), player: 0 }), act('R9', { page: pick(LISTS.page) })], goal: `Dostarcz ${n} × ${good}: ${placeName(area)}.` };
    },
    population: () => ({ name: 'Cel: 80 ludzi', conds: [cond('G31', { player: 0, n: 80 })], acts: [act('R9', { page: 'Droga przez przełęcz' })], goal: 'Rozwiń osadę do 80 ludzi.' }),
    reach: () => {
      const area = pick(areas);
      return { name: `Dotarcie: ${placeName(area)}`, conds: [cond('G22', { player: 0, area })], acts: [act('R16', { player: 0, area: pick(areas) }), act('R10', { rule: 'next' })] };
    },
    victory: () => ({ name: 'Zwycięstwo', conds: [cond('G21', { player: 2 }), cond('G21', { player: 3 })], acts: [act('R9', { page: 'Zwycięstwo' }), act('R12', { player: 0 })] }),
    heroLost: () => ({ name: 'Porażka: Bjarni nie żyje', conds: [cond('G18', { people: 'g3' })], acts: [act('R9', { page: 'Porażka' }), act('R13', { player: 0 }), act('R39')] }),
    quartersLost: () => ({ name: 'Porażka: duchy', conds: [cond('G18', { people: 'g9' })], acts: [act('R13', { player: 0 })] }),
    timeLimit: () => ({ name: 'Limit czasu', conds: [cond('G28', { time: 5400 })], acts: [act('R9', { page: 'Porażka' }), act('R13', { player: 0 }), act('R39')] }),
    cleanup: (ctx) => ({ name: 'Sprzątanie', startsOn: false, conds: [cond('G50', { rule: ctx.prev })], acts: [act('R11', { rule: ctx.prev }), act('R20', { pick: 1, rule: ctx.prev })] }),
    join: () => ({ name: 'Wioska dołącza', conds: [cond('G32', { player: 0, player2: 1 }), cond('G30', { tribute: 'Cło Franków' })], acts: [act('R22', { player: 1, player2: 0 }), act('R9', { page: 'Frankowie proszą o pomoc' })] }),
    tributeOpen: () => {
      const tribute = pick(LISTS.tribute);
      return { name: `Wystaw: ${tribute}`, conds: [cond('G0')], acts: [act('R27', { tribute, player: 0, player2: 1, text: tribute }), act('R28', { tribute, n: between(10, 80, 10), good: pick(LISTS.good) }), act('R28', { tribute, n: between(5, 30, 5), good: 'Moneta' }), act('R10', { rule: 'next' })] };
    },
    tributePaid: () => {
      const tribute = pick(LISTS.tribute);
      return { name: `Zapłacono: ${tribute}`, startsOn: false, conds: [cond('G30', { tribute })], acts: [act('R19', { player: 1, player2: 0, attitude: 'przyjazny', flag0: true }), act('R21', { player: 0, people: 'g8' }), act('R58', { tribute })] };
    },
    tradeDone: () => ({ name: 'Handel z kupcami', conds: [cond('G42', { player: 0, player2: 3, n: between(20, 100, 10) })], acts: [act('R41', { n: 20, good: 'Złoto', player: 0 })] }),
    wave: (ctx) => {
      const number = (waveCount[ctx.folder] = (waveCount[ctx.folder] ?? 0) + 1);
      const sea = ctx.folder.includes('morze');
      const group = sea ? 'g2' : 'g1';
      return { name: `Fala ${number}`, startsOn: number === 1, conds: [cond('G28', { time: between(300, 900, 60) })], acts: [act('R86', { player: 2, n: between(4, 16), job: soldier(), tribe: 'Wiking', point: sea ? 'p5' : 'p7', people: group }), act('R23', { people: group, point: 'p8' }), act('R10', { rule: 'next' })] };
    },
    waveLoop: (ctx) => {
      const group = ctx.folder.includes('morze') ? 'g2' : 'g1';
      return { name: 'Fale bez końca', startsOn: false, repeat: true, pause: ctx.folder.includes('morze') ? null : 600, conds: ctx.folder.includes('morze') ? [cond('G18', { people: group })] : [cond('G28', { time: 600 })], acts: [act('R86', { player: 2, n: 12, job: soldier(), tribe: 'Wiking', point: 'p7', people: group }), act('R23', { people: group, point: 'p8' })] };
    },
    landing: () => ({ name: 'Desant w zatoce', startsOn: false, conds: [cond('G12', { vehicles: 'v1', area: 'a6' })], acts: [act('R90', { people: 'g2' }), act('R23', { people: 'g2', point: 'p8' }), act('R26', { sound: 'Magic Horn', point: 'p5' })] }),
    ambush: () => ({ name: 'Zasadzka', conds: [cond('G11', { people: 'g3', area: pick(areas) }), cond('G13', { people: 'g3', people2: 'g7', range: between(6, 20) })], quorum: 'any', acts: [act('R86', { player: 2, n: between(3, 9), job: soldier(), tribe: 'Wiking', point: 'p2', people: 'g7' }), act('R23', { people: 'g7', point: 'p2' }), act('R50', { people: 'g7', pick: 0, traits: 'napastliwy' })] }),
    openPath: () => ({ name: 'Otwórz przełęcz', conds: [cond('G18', { people: 'g7' })], acts: [act('R8', { point: 'p2' }), act('R9', { page: 'Droga przez przełęcz' })] }),
    reinforce: () => ({ name: 'Posiłki Franków', startsOn: false, conds: [cond('G50', { rule: 'prev' }), cond('G28', { time: between(60, 300, 30) })], acts: [act('R86', { player: 1, n: between(4, 10), job: soldier(), tribe: 'Frank', point: 'p3', people: 'g6' }), act('R21', { player: 0, people: 'g6' }), act('R85', { point: 'p3' })] }),
    weather: () => ({ name: 'Pogoda', repeat: true, pause: between(240, 900, 60), conds: [cond('G45', { time: between(300, 900, 60) })], acts: [act('R61', { pick: between(0, 2), area: pick(areas), n: between(1, 6) })] }),
    sound: () => ({ name: 'Dźwięk w tle', repeat: true, pause: null, conds: [cond('G22', { player: 0, area: pick(areas) })], acts: [act('R26', { sound: pick(LISTS.sound), point: pick(points) })] }),
    quake: () => ({ name: 'Trzęsienie ziemi', conds: [cond('G28', { time: between(900, 3000, 60) })], acts: [act('R62', { time: between(5, 20) }), act('R81', { n: between(20, 80, 10), player: 0, area: 'a7' })] }),
  };

  for (const [name, kinds] of FOLDERS) {
    const folder = { id: `f${folders.length + 1}`, name, open: folders.length < 2 };
    folders.push(folder);
    kinds.forEach((kind, k) => {
      const id = `r${++serial}`;
      const made = PATTERNS[kind]({ k, folder: name, prev: `r${serial - 1}`, id });
      rules.push({ id, folder: folder.id, used: true, startsOn: true, repeat: false, pause: null, quorum: 'all', goal: null, note: '', ...made });
    });
  }
  resolveReferences(rules);
  addImportedOddities(rules);
  return { folders, rules };

  function placeName(id) {
    return DEMO_PLACES.find((place) => place.id === id).name;
  }
}

function resolveReferences(rules) {
  rules.forEach((rule, index) => {
    for (const line of [...rule.conds, ...rule.acts]) {
      if (line.v?.rule === 'self') line.v.rule = rule.id;
      if (line.v?.rule === 'next') line.v.rule = rules[Math.min(index + 1, rules.length - 1)].id;
      if (line.v?.rule === 'prev') line.v.rule = rules[Math.max(index - 1, 0)].id;
      if (line.v?.rule === 'r0') line.v.rule = rules[0].id;
    }
  });
}

// What an imported map brings: lines the game does not understand, a rule left out, a shared group
// number and a note.
function addImportedOddities(rules) {
  rules[40].conds.push({ raw: 'NumberOfHumansNearPos 2 150 90 12 5' });
  rules[40].note = 'Z oryginalnej mapy. Sprawdzić, czy ten warunek był potrzebny.';
  rules[97].acts.push({ raw: 'SetLandspace 150 90 rock_big 1' });
  rules[58].used = false;
  rules[120].conds[0] = { e: 'G18', v: { people: 'g10' } };
  rules[12].acts[0] = { e: 'R86', v: { player: 0, n: 0, job: 'Tragarz', point: null } };
}
