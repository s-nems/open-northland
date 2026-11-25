// What the Texts and files stage knows: the languages, the size caps, the demo content, and the one
// list of every text of the map, from which the table, the missing counts and Check all read.

import { plural } from './data.js';
import { ENTRY, kindOfSlot } from './rules-catalog.js';
import { orderOf, project } from './state.js';

// Language names are the game's own (its settings list each language in that language); `in` is
// the Polish form for running text ("w języku angielskim").
export const LANGUAGES = [
  { id: 'pl', label: 'Polski', in: 'polskim', short: 'PL' },
  { id: 'en', label: 'English', in: 'angielskim', short: 'EN' },
  { id: 'de', label: 'Deutsch', in: 'niemieckim', short: 'DE' },
  { id: 'it', label: 'Italiano', in: 'włoskim', short: 'IT' },
  { id: 'ru', label: 'Русский', in: 'rosyjskim', short: 'RU' },
  { id: 'chs', label: '简体中文', in: 'chińskim uproszczonym', short: 'CHS' },
  { id: 'cht', label: '繁體中文', in: 'chińskim tradycyjnym', short: 'CHT' },
];
export const languageOf = (id) => LANGUAGES.find((language) => language.id === id);

export const BYTES_PER_MIB = 1024 * 1024;
export const MAP_BUDGET_BYTES = 24 * BYTES_PER_MIB;
// A map holds at most this many files, whatever their size.
export const MAX_FILES = 512;
export const CAP_BYTES = { picture: 2 * BYTES_PER_MIB, voice: 1.5 * BYTES_PER_MIB };
export const FILE_KINDS = { picture: 'Obraz', voice: 'Nagranie lektora' };
// The game's own words for these two settings (lobby "Pogoda", settings "Muzyka").
export const WEATHERS = ['Mapa', 'Zmienna', 'Zima', 'Wyłączona'];
export const MUSIC = ['Mapa', 'Nacja'];

export const formatMib = (bytes) => (bytes / BYTES_PER_MIB).toFixed(1).replace('.', ',');
const mib = (value) => Math.round(value * BYTES_PER_MIB);

// What each text slot of a rule is to the player.
const SLOT_NAMES = { R73: 'Napis na ekranie', R74: 'Napis z licznikiem', R75: 'Napis z licznikiem', R76: 'Napis z licznikiem', R77: 'Napis z licznikiem', R78: 'Napis z licznikiem', R27: 'Opis trybutu', R60: 'Imię postaci' };
const GOAL = 'goal';

// ---------- every text of the map, in one list ----------
// A row: { key, group: 'rule' | 'map' | 'page', what, where, pl, ruleId?, field?, pageId?, skipped? }.
export function ruleTextRows() {
  const rows = [];
  for (const rule of project.rules) {
    const where = `#${orderOf(rule)} „${rule.name}”`;
    const base = { group: 'rule', ruleId: rule.id, where, skipped: !rule.used };
    if (rule.goal !== null) rows.push({ ...base, key: `${rule.id}:${GOAL}`, field: GOAL, what: 'Cel misji', pl: rule.goal });
    for (const [prefix, lines] of [['c', rule.conds], ['a', rule.acts]]) {
      lines.forEach((line, index) => {
        if (line.raw !== undefined) return;
        for (const slot of ENTRY[line.e].slots.filter((candidate) => kindOfSlot(candidate) === 'text')) {
          const field = `${prefix}${index}:${slot}`;
          rows.push({ ...base, key: `${rule.id}:${field}`, field, what: SLOT_NAMES[line.e] ?? 'Tekst', pl: line.v[slot] ?? '' });
        }
      });
    }
  }
  return rows;
}

export function otherTextRows() {
  const { texts } = project;
  const rows = [
    { key: 'map:name', group: 'map', what: 'Nazwa mapy', where: 'Mapa', pl: project.name, field: 'name' },
    { key: 'map:description', group: 'map', what: 'Opis mapy', where: 'Mapa', pl: texts.map.description.pl ?? '', field: 'description' },
  ];
  for (const page of texts.pages.filter((candidate) => candidate.layout === 'editor')) {
    rows.push({ key: `page:${page.id}:title`, group: 'page', pageId: page.id, what: 'Tytuł odprawy', where: `Odprawa „${page.name}”`, pl: page.title.pl ?? '' });
    rows.push({ key: `page:${page.id}:text`, group: 'page', pageId: page.id, what: 'Tekst odprawy', where: `Odprawa „${page.name}”`, pl: page.text.pl ?? '' });
  }
  return rows;
}

export function translationOf(row, language) {
  const { texts } = project;
  if (row.group === 'page') return texts.pages.find((page) => page.id === row.pageId)[row.key.endsWith(':title') ? 'title' : 'text'][language] ?? '';
  if (row.key === 'map:description') return texts.map.description[language] ?? '';
  return texts.translations[row.key]?.[language] ?? '';
}

// A text counts as missing only when the player would see it: it exists in Polish and its rule is in the game.
export const isMissing = (row, language) => row.pl.trim() !== '' && !row.skipped && translationOf(row, language).trim() === '';
export const missingRows = (language) => [...ruleTextRows(), ...otherTextRows()].filter((row) => isMissing(row, language));

// Translations whose rule or slot is gone. They stay until the author removes them.
export function orphanRows() {
  const live = new Set(ruleTextRows().map((row) => row.key));
  return Object.entries(project.texts.translations).filter(([key]) => !key.startsWith('map:') && !live.has(key)).map(([key, entry]) => ({ key, group: 'orphan', what: 'Nieużywany tekst', where: entry.where ?? 'usunięta reguła', pl: entry.source ?? '' }));
}

export const usedBytes = () => project.texts.files.reduce((sum, file) => sum + file.bytes, 0);
export const textsWord = (count) => plural(count, 'tekstu', 'tekstów', 'tekstów');

// Where a file is used: the map picture, briefing pictures and voices.
export function fileUses(file) {
  const { texts } = project;
  const uses = [];
  if (texts.map.picture === file.id) uses.push({ label: 'obraz mapy', tab: 'map' });
  for (const page of texts.pages) {
    if (page.picture === file.id) uses.push({ label: `odprawa „${page.name}”`, tab: 'pages', page: page.name });
    for (const [language, id] of Object.entries(page.voice)) if (id === file.id) uses.push({ label: `odprawa „${page.name}” (${languageOf(language).short})`, tab: 'pages', page: page.name });
  }
  return uses;
}

// ---------- demo content ----------
const ENGLISH = {
  'Zbuduj osadę nad fiordem i przetrwaj najazd.': 'Build a settlement by the fjord and survive the raid.',
  'Rozwiń osadę do 80 ludzi.': 'Grow the settlement to 80 people.',
  'Zima nadchodzi': 'Winter is coming',
  'Frankowie czekają na odpowiedź': 'The Franks await an answer',
  'Na morzu widać żagle': 'Sails on the horizon',
  'Okup za jeńców': 'Ransom for the captives',
  'Cło Franków': 'Frankish toll',
  'Zapłata za statek': 'Payment for the ship',
};
const english = (text) => ENGLISH[text] ?? text.replace(/^Zbuduj:/, 'Build:').replace(/^Dostarcz/, 'Deliver');
// Every this-many-th text of the demo scenario is left without an English translation.
const UNTRANSLATED_EVERY = 5;

const PAGE_TEXTS = {
  Wstęp: ['Osada nad fiordem', 'Eryk przybił do brzegu z garstką ludzi. Zbuduj osadę, zanim przyjdzie zima, i wypatruj żagli na horyzoncie.', 'A settlement by the fjord', 'Eric has landed with a handful of men. Build a settlement before winter comes and watch the horizon for sails.'],
  'Frankowie proszą o pomoc': ['Poselstwo z doliny', 'Frankowie z doliny proszą o żelazo. Kto im pomoże, zyska sojusznika.', 'Envoys from the valley', ''],
  'Pierwszy atak': ['Żagle na morzu', 'Najeźdźcy lądują w zatoce. Broń kwatery.', '', ''],
  'Zdrada kupców': ['Zdrada', 'Kupcy z południa sprzedali twoje plany wrogom.', 'Betrayal', 'The southern merchants have sold your plans to the enemy.'],
  'Droga przez przełęcz': ['Droga przez przełęcz', 'Śnieg zasypał szlak. Przejdą tylko ci, którzy znają stare ścieżki.', '', ''],
  Zwycięstwo: ['Zwycięstwo', 'Fiord jest twój. Skaldowie będą o tym śpiewać.', 'Victory', 'The fjord is yours. The skalds will sing of it.'],
  Porażka: ['Porażka', 'Osada spłonęła, a ludzie rozproszyli się po lasach.', 'Defeat', 'The settlement has burned and its people scattered.'],
};
const IMPORTED_PAGE = 'Droga przez przełęcz';

export function demoTexts(pageNames) {
  const files = [
    { id: 'f1', kind: 'picture', name: 'fiord-polnocny.png', bytes: mib(1.4) },
    { id: 'f2', kind: 'picture', name: 'wstep.png', bytes: mib(0.9) },
    { id: 'f3', kind: 'voice', name: 'wstep-pl.ogg', bytes: mib(0.4), originalBytes: mib(3.1) },
    { id: 'f4', kind: 'voice', name: 'wstep-en.ogg', bytes: mib(0.4), originalBytes: mib(2.9) },
    { id: 'f5', kind: 'picture', name: 'stary-szkic.png', bytes: mib(0.6) },
  ];
  const pages = pageNames.map((name, index) => {
    const [title = name, text = '', titleEn = '', textEn = ''] = PAGE_TEXTS[name] ?? [];
    const first = index === 0;
    return { id: `pg${index + 1}`, name, layout: name === IMPORTED_PAGE ? 'imported' : 'editor', title: { pl: title, en: titleEn }, text: { pl: text, en: textEn }, picture: first ? 'f2' : null, voice: first ? { pl: 'f3', en: 'f4' } : {} };
  });
  const texts = { ...blankTexts(), languages: ['pl', 'en'], second: 'en', pages, files };
  texts.map = { ...texts.map, description: { pl: 'Osada nad fiordem, Frankowie w dolinie i żagle na horyzoncie.', en: '' }, author: 'Sigrid', picture: 'f1' };
  ruleTextRows().forEach((row, index) => {
    if (index % UNTRANSLATED_EVERY !== UNTRANSLATED_EVERY - 1) texts.translations[row.key] = { en: english(row.pl), source: row.pl };
  });
  texts.translations['map:name'] = { en: 'Northern Fjord' };
  texts.translations['r-removed:goal'] = { en: 'Bring the cattle to the pass.', source: 'Przyprowadź bydło na przełęcz.', where: 'usunięta reguła „Cel: bydło”' };
  return texts;
}

export function blankTexts() {
  return { required: 'pl', languages: ['pl'], second: null, map: { description: { pl: '' }, author: '', picture: null, weather: WEATHERS[0], music: MUSIC[0] }, translations: {}, pages: [], files: [] };
}

// What the faked file picker "finds", in turn. The third one is over the picture cap on purpose.
export const FAKE_UPLOADS = [
  { kind: 'voice', source: 'pierwszy-atak-pl.wav', name: 'pierwszy-atak-pl.ogg', originalBytes: mib(4.2), bytes: mib(0.6) },
  { kind: 'picture', source: 'przelecz.jpg', name: 'przelecz.png', originalBytes: mib(0.5), bytes: mib(1.2) },
  { kind: 'picture', source: 'panorama.png', name: 'panorama.png', originalBytes: mib(3.4), bytes: mib(3.4) },
  { kind: 'voice', source: 'zwyciestwo-pl.mp3', name: 'zwyciestwo-pl.ogg', originalBytes: mib(1.8), bytes: mib(0.3) },
];
