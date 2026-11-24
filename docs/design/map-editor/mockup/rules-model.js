// Turns a rule into sentences, search text, warnings and "used by" links.
// Sentence grammar follows ../RULES.md: the template owns the inflected noun, a slot fills a number
// or a quoted name after it.

import { formatTime, playerLabel, plural } from './data.js';
import { ENTRY, QUORUMS, kindOfSlot } from './rules-catalog.js';
import { groupOf, orderOf, placeOf, playerOf, project, ruleOf } from './state.js';

export const GROUP_KINDS = new Set(['people', 'houses', 'vehicles', 'animals']);
export const PLACE_KINDS = new Set(['point', 'area']);
const QUOTED_KINDS = new Set(['tribute', 'page', 'signal', 'text', 'submap']);
const TIME_ENTRIES = new Set(['G28', 'G45']);
const CHECK_PERIOD_SECONDS = 3;
// A slot value such as "all:2": every person of player 2, with no group of their own.
const EVERYONE = 'all:';
// In running text a player reads "gracz 2 (czerwony)"; a chip shows the colour mark instead.
const PLAYER_LABEL = /^(\d+) (\D.*)$/;
const TOKEN = /(\{\w+\}|\[[^\]]*\])/;
export const SLOT_PROMPTS = { player: 'gracz', point: 'punkt', area: 'obszar', people: 'grupa', houses: 'grupa budynków', vehicles: 'grupa wehikułów', animals: 'grupa zwierząt', rule: 'reguła', time: 'czas', n: 'ile', good: 'towar', house: 'budynek', job: 'zawód', text: 'tekst', range: 'ile hexów', attitude: 'stosunek', tribute: 'trybut', page: 'odprawa' };

export const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
export const hexes = (count) => `${count} ${plural(count, 'hex', 'hexy', 'hexów')}`;
const quote = (name) => `„${name}”`;

// Splits a sentence into text, slots and optional parts. A part without a slot is a yes/no flag
// stored as `flag<index>`.
const parsed = new Map();
function partsOf(text) {
  if (!parsed.has(text)) {
    let flags = 0;
    const split = (source) => source.split(TOKEN).filter((piece) => piece !== '').map((piece) => {
      if (piece.startsWith('{')) return { type: 'slot', slot: piece.slice(1, -1) };
      if (!piece.startsWith('[')) return { type: 'text', text: piece };
      const parts = split(piece.slice(1, -1));
      const slots = parts.filter((part) => part.type === 'slot').map((part) => part.slot);
      return { type: 'optional', parts, slots, flag: slots.length === 0 ? `flag${flags++}` : null, label: piece.slice(1, -1).replace(/[:„”]|\{\w+\}/g, '').trim() };
    });
    parsed.set(text, split(text));
  }
  return parsed.get(text);
}

// "10:00 since this rule was switched on" is exact but opaque; a rule that starts on and is never
// switched on again says "after 10:00 of play", and a repeating one "every 10:00".
function sentenceOf(line, rule) {
  const entry = ENTRY[line.e];
  if (line.e !== 'G28' || rule === null) return entry.text;
  if (rule.repeat) return 'co {time}';
  return rule.startsOn && !isSwitchedOnByOthers(rule) ? 'po {time} gry' : entry.text;
}

export const isSwitchedOnByOthers = (rule) => referrers(rule.id).some((link) => link.entry === 'R10');
export const hasTimeCondition = (rule) => rule.conds.some((line) => TIME_ENTRIES.has(line.e));
const isSet = (value) => value !== null && value !== undefined && value !== '';

export function valueLabel(kind, value, entry) {
  if (!isSet(value)) return null;
  if (kind === 'player') return playerOf(value) ? playerLabel(playerOf(value)) : String(value);
  if (kind === 'time') return formatTime(value);
  if (kind === 'range') return hexes(value);
  if (PLACE_KINDS.has(kind)) return placeOf(value) ? quote(placeOf(value).name) : null;
  if (GROUP_KINDS.has(kind) && String(value).startsWith(EVERYONE)) return `„wszyscy ludzie gracza ${value.slice(EVERYONE.length)}”`;
  if (GROUP_KINDS.has(kind)) return groupOf(value) ? quote(groupOf(value).name) : null;
  if (kind === 'rule') return ruleOf(value) ? quote(ruleOf(value).name) : null;
  if (QUOTED_KINDS.has(kind)) return quote(value);
  if (kind === 'pick') return entry.picks[value];
  return String(value);
}

const optionalShown = (part, line) => (part.flag !== null ? line.v[part.flag] === true : part.slots.every((slot) => isSet(line.v[slot])));

export function lineText(line, rule = null) {
  if (line.raw !== undefined) return line.raw;
  const entry = ENTRY[line.e];
  const render = (parts) => parts.map((part) => {
    if (part.type === 'text') return part.text;
    if (part.type === 'slot') {
      const kind = kindOfSlot(part.slot);
      const label = valueLabel(kind, line.v[part.slot], entry) ?? '…';
      return kind === 'player' ? label.replace(PLAYER_LABEL, '$1 ($2)') : label;
    }
    return optionalShown(part, line) ? `, ${render(part.parts)}` : '';
  }).join('');
  return render(partsOf(sentenceOf(line, rule))).replace(/ +,/g, ',').replace(/ +/g, ' ').trim();
}

// `address` names the line ("c0", "a2") so a click on a slot can find its value again.
export function lineHtml(line, rule, address) {
  if (line.raw !== undefined) return `<code class="ru-raw">${escapeHtml(line.raw)}</code>`;
  const entry = ENTRY[line.e];
  const slotHtml = (slot) => {
    const kind = kindOfSlot(slot);
    const label = valueLabel(kind, line.v[slot], entry);
    const colour = kind === 'player' && label !== null ? ` style="--player:${playerOf(line.v[slot])?.colour ?? '#999'}"` : '';
    return `<button type="button" class="ru-slot" data-kind="${kind}" data-slot="${slot}" data-line="${address}"${label === null ? ' data-empty="true"' : ''}${colour}>${escapeHtml(label ?? SLOT_PROMPTS[kind] ?? 'wybierz')}</button>`;
  };
  const render = (parts) => parts.map((part) => {
    if (part.type === 'text') return escapeHtml(part.text);
    if (part.type === 'slot') return slotHtml(part.slot);
    if (part.flag !== null) return `<button type="button" class="ru-option" data-flag="${part.flag}" data-line="${address}" aria-pressed="${line.v[part.flag] === true}">${escapeHtml(part.label)}</button>`;
    if (optionalShown(part, line)) return `<span class="ru-optional">${render(part.parts)}</span>`;
    return `<button type="button" class="ru-option" data-slot="${part.slots[0]}" data-kind="${kindOfSlot(part.slots[0])}" data-line="${address}" aria-pressed="false">${escapeHtml(part.label)}</button>`;
  }).join('');
  return render(partsOf(sentenceOf(line, rule)));
}

// Order matters, so actions are joined with "potem", never with "i".
const joinActions = (texts) => texts.join(', potem ');

function leadOf(rule) {
  const conds = rule.conds.filter((line) => line.e !== 'G0');
  // "Po włączeniu" is exact only for a rule that another rule switches on.
  if (conds.length === 0) return rule.startsOn && !isSwitchedOnByOthers(rule) ? 'Na początku gry' : 'Od razu po włączeniu';
  const texts = conds.map((line) => lineText(line, rule));
  if (conds.length === 1 && conds[0].e === 'G28' && !texts[0].startsWith('minęło')) return texts[0][0].toUpperCase() + texts[0].slice(1);
  const quorum = QUORUMS.find((candidate) => candidate.id === rule.quorum);
  return `Gdy ${conds.length > 1 && quorum.lead ? quorum.lead : texts.join(quorum.joiner ?? ' i ')}`;
}

// The pause of a repeating rule without a time condition. With one, that condition is the interval.
export const pauseText = (rule) => (rule.repeat && rule.pause !== null ? `nie częściej niż co ${formatTime(rule.pause)}` : '');

// The whole rule as one line: "Gdy A i B: X, potem Y. Raz."
export function ruleSummary(rule) {
  if (rule.acts.length === 0) return 'Ta reguła jeszcze nic nie robi.';
  const pause = pauseText(rule);
  return `${leadOf(rule)}${pause === '' ? '' : `, ${pause}`}: ${joinActions(rule.acts.map((line) => lineText(line, rule)))}. ${rule.repeat ? 'Powtarzaj.' : 'Raz.'}`;
}

const searchCache = new WeakMap();

// Search covers the name, every sentence, the goal text, the note and the original script names.
export function ruleSearchText(rule) {
  const key = `${orderOf(rule)}${JSON.stringify(rule)}`;
  const cached = searchCache.get(rule);
  if (cached?.key === key) return cached.text;
  const lines = [...rule.conds, ...rule.acts];
  const text = [`#${orderOf(rule)}`, rule.name, rule.goal ?? '', rule.note, ...lines.map((line) => lineText(line, rule)), ...lines.map((line) => (line.raw === undefined ? ENTRY[line.e].op : ''))].join(' ').toLowerCase();
  searchCache.set(rule, { key, text });
  return text;
}

// Tokens such as "player:2", "place:a3", "group:g1", "rule:r17" for filters and "used by" lists.
export function usesOf(rule) {
  const tokens = new Set();
  for (const line of [...rule.conds, ...rule.acts]) {
    if (line.raw !== undefined) continue;
    for (const slot of ENTRY[line.e].slots) {
      const kind = kindOfSlot(slot);
      const value = line.v[slot];
      if (value === null || value === undefined) continue;
      if (kind === 'player') tokens.add(`player:${value}`);
      if (PLACE_KINDS.has(kind)) tokens.add(`place:${value}`);
      if (GROUP_KINDS.has(kind)) tokens.add(`group:${value}`);
      if (kind === 'rule') tokens.add(`rule:${value}`);
    }
  }
  return tokens;
}

export const usedBy = (token) => project.rules.filter((rule) => usesOf(rule).has(token));

// How the opened rule names a rule that points at it: the phrase, then the link.
const REFERENCE_PHRASES = { R10: 'Włącza ją', R11: 'Wyłącza ją', R20: 'W celach misji pokazuje ją lub ukrywa', G50: 'Na tę regułę czeka', G46: 'O to, czy ta reguła czeka, pyta', G29: 'Jej warunki sprawdza' };

// Every line of another rule that names this one.
export function referrers(ruleId) {
  const links = [];
  for (const rule of project.rules) {
    if (rule.id === ruleId) continue;
    for (const line of [...rule.conds, ...rule.acts]) {
      if (line.raw === undefined && line.v.rule === ruleId) links.push({ rule, line, entry: line.e, before: REFERENCE_PHRASES[line.e] ?? 'Odwołuje się do niej' });
    }
  }
  return links;
}

// A warning is { text, focus, parts? }. `focus` names the control that fixes it: a slot as
// "c0:player", "pause" or "acts". `parts` are the words of "Uzupełnij: gracz, punkt", one per slot.
export function ruleWarnings(rule) {
  const warnings = [];
  const missing = [];
  const lines = [...rule.conds.map((line, index) => ({ line, part: 'condition', address: `c${index}` })), ...rule.acts.map((line, index) => ({ line, part: 'action', address: `a${index}` }))];
  for (const { line, part, address } of lines) {
    if (line.raw !== undefined) {
      warnings.push({ text: `Gra nie rozumie linii „${line.raw}”. ${part === 'condition' ? 'Czyta ją jako warunek zawsze spełniony.' : 'Ten skutek nic nie robi.'}`, focus: address });
      continue;
    }
    const entry = ENTRY[line.e];
    if (entry.unsupported) warnings.push({ text: `Gra nie wykonuje linii „${entry.op}”.`, focus: address });
    for (const slot of entry.slots) {
      const kind = kindOfSlot(slot);
      const value = line.v[slot];
      const focus = `${address}:${slot}`;
      if (!isSet(value) && entry.required.includes(slot)) missing.push({ label: SLOT_PROMPTS[kind] ?? 'pole', focus });
      if (kind === 'n' && value === 0) warnings.push({ text: `Liczba 0 w zdaniu „${lineText(line, rule)}”: ${ZERO_EFFECTS[line.e] ?? 'ta linia nic nie zmieni'}.`, focus });
      const group = GROUP_KINDS.has(kind) ? groupOf(value) : undefined;
      if (group?.neverFilled && line.e === 'G18') warnings.push({ text: `Grupa „${group.name}” jest pusta, więc warunek jest spełniony od razu.`, focus });
      if (group?.imported) warnings.push({ text: `Numer ${group.number} noszą różne grupy z oryginalnej mapy. Rozdziel je, zanim zmienisz tę regułę.`, focus });
    }
  }
  if (missing.length > 0) warnings.unshift({ text: `Uzupełnij: ${missing.map((part) => part.label).join(', ')}.`, focus: missing[0].focus, parts: missing });
  if (rule.repeat && rule.pause === null && !hasTimeCondition(rule)) {
    warnings.push({ text: `Powtarza się co ${CHECK_PERIOD_SECONDS} s, dopóki warunki są spełnione. Ustaw „nie częściej niż co”.`, focus: 'pause' });
  }
  const ends = (id) => rule.acts.some((line) => line.e === id);
  if (ends('R13') && !ends('R39') && !ends('R17')) warnings.push({ text: 'Porażka nie zatrzymuje gracza. Dodaj skutek „wyłącz wszystkie reguły” albo „zakończ mapę”.', focus: 'acts' });
  if (rule.quorum === 'any' && rule.conds.length === 0) warnings.push({ text: '„Którykolwiek z warunków” bez warunków nie spełni się nigdy.', focus: 'conds' });
  return warnings;
}

// What a zero really does, said in the warning instead of "the game treats it its own way".
const ZERO_EFFECTS = { R86: 'nikt się nie pojawi', R41: 'magazyny nic nie dostaną', R28: 'trybut nic nie kosztuje', G31: 'warunek jest spełniony od razu', G3: 'warunek jest spełniony od razu' };

export const CHECK_PERIOD = CHECK_PERIOD_SECONDS;
