// The one-line form of a rule in the list: "Po 10:00 → stosunek 0 i 2: przyjazny". A player is a
// colour chip with its number; names in brackets are left to the opened rule.

import { formatTime } from './data.js';
import { ENTRY, kindOfSlot } from './rules-catalog.js';
import { escapeHtml, hasTimeCondition, isSwitchedOnByOthers, valueLabel } from './rules-model.js';
import { playerOf } from './state.js';

const ARROW = '→';
// Short sentences of the common lines. An entry without one uses its full sentence, cut by the row.
const SHORT = {
  G0: 'na początku',
  G28: 'po {time}',
  G45: 'po losowym czasie do {time}',
  G46: 'reguła {rule} czeka',
  G50: 'po regule {rule}',
  G21: '{player} odpadł',
  G24: '{player} wobec {player2}: {attitude}',
  G32: '{player} spotkał {player2}',
  G31: '{player} ma {n} mieszkańców',
  G26: '{player} ma {n} żołnierzy',
  G18: 'grupa {people} nie żyje',
  G40: '{player} stracił {n} ludzi',
  G22: '{player} w obszarze {area}',
  G11: '{people} w obszarze {area}',
  G13: '{people} blisko {people2}',
  G12: '{vehicles} w obszarze {area}',
  G3: '{player} ma {n} × {house}',
  G30: 'trybut {tribute} zapłacony',
  G54: '{n} × {good} w obszarze {area}',
  G39: '{player} wytwarza {good}',
  G42: '{player} handlował z {player2}',
  R10: 'włącz {rule}',
  R11: 'wyłącz {rule}',
  R39: 'wyłącz wszystkie reguły',
  R12: '{player} wygrywa',
  R13: '{player} przegrywa',
  R19: 'stosunek {player} i {player2}: {attitude}',
  R45: '{pick} stosunek {player} i {player2}',
  R22: '{player2} przejmuje gracza {player}',
  R86: '{player} dostaje {n} × {job}',
  R1: '{player} dostaje: {job}',
  R54: 'pojawia się {species}',
  R21: '{player} przejmuje {people}',
  R50: '{people}: {pick} {traits}',
  R23: 'wyślij {people} do {point}',
  R90: '{people} wysiada',
  R16: 'odsłoń {player} obszar {area}',
  R27: 'trybut {tribute}',
  R28: 'do trybutu {n} × {good}',
  R58: 'wycofaj trybut {tribute}',
  R31: '{houses} + {n} × {good}',
  R41: '{player} + {n} × {good}',
  R38: 'odkrycie {house}',
  R37: 'odkrycie zawodu {job}',
  R43: 'odkrycie wyrobu {good}',
  R8: 'usuń obiekt z {point}',
  R61: '{pick} w obszarze {area}',
  R62: 'trzęsienie ziemi {time}',
  R81: 'zniszczenia w obszarze {area}',
  R9: 'odprawa {page}',
  R20: '{pick} cel {rule}',
  R26: 'dźwięk {sound}',
  R85: 'kamera do {point}',
  R73: 'napis {text}',
};

const chip = (n) => `<i class="ru-pchip" style="--player:${playerOf(n)?.colour ?? '#999'}">${n}</i>`;

function shortLine(line) {
  if (line.raw !== undefined) return `<code>${escapeHtml(line.raw.split(' ')[0])}</code>`;
  const entry = ENTRY[line.e];
  const text = SHORT[line.e] ?? entry.text.replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '').replace(/gracz(a|owi|e)? (?=\{player)/g, '');
  return escapeHtml(text).replace(/\{(\w+)\}/g, (_, slot) => {
    const kind = kindOfSlot(slot);
    const value = line.v[slot];
    if (kind === 'player') return value === null || value === undefined ? '…' : chip(value);
    return escapeHtml(valueLabel(kind, value, entry) ?? '…');
  });
}

function shortLead(rule) {
  const conds = rule.conds.filter((line) => line.e !== 'G0');
  if (conds.length === 0) return rule.startsOn && !isSwitchedOnByOthers(rule) ? 'Na początku' : 'Po włączeniu';
  const first = conds[0];
  const more = conds.length > 1 ? ` +${conds.length - 1}` : '';
  if (first.e === 'G28' && first.v.time !== null) return `${rule.repeat ? 'Co' : 'Po'} ${formatTime(first.v.time)}${more}`;
  const text = shortLine(first);
  return `${text[0] === '<' ? text : text[0].toUpperCase() + text.slice(1)}${more}`;
}

// HTML: the first condition, an arrow, the first action and how many more follow.
export function ruleShort(rule) {
  if (rule.acts.length === 0) return `${shortLead(rule)} ${ARROW} jeszcze nic nie robi`;
  const pause = rule.repeat && rule.pause !== null && !hasTimeCondition(rule) ? `, co ${formatTime(rule.pause)}` : '';
  return `${shortLead(rule)}${pause} ${ARROW} ${shortLine(rule.acts[0])}${rule.acts.length > 1 ? ` <small>+${rule.acts.length - 1}</small>` : ''}`;
}
