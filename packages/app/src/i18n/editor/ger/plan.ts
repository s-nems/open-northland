import type { EditorMessages } from '../eng/index.js';

/** Die Sätze des Computerplans eines Spielers (RULES.md, Abschnitt 6). */
export const planVocabulary = {
  conditions: {
    true: 'immer',
    onTime: 'seit dem Kartenstart sind {ticks} vergangen',
    onTimer:
      'zuerst {delayTicks} lang nicht erfüllt, dann im Wechsel: {activeTicks} lang erfüllt, {inactiveTicks} lang nicht',
    onConditions: '{mode}: {slots}',
    onConditionChangeDelayed: {
      activation: 'seit {source} erfüllt wurde, sind {delayTicks} vergangen',
      deactivation: 'seit {source} nicht mehr erfüllt ist, sind {delayTicks} vergangen',
    },
    onDiplomacyChange: 'das Verhältnis von Spieler {from} zu Spieler {to} ist {stance}',
    onCreatureInRange: {
      seat: 'jemand von Spieler {player} ist im Gebiet {area}',
      any: '{player} hat jemanden im Gebiet {area}',
    },
    onHouseInRange: {
      seat: 'Spieler {player} hat im Gebiet {area}: {houseType}',
      any: '{player} hat im Gebiet {area}: {houseType}',
    },
    onPlayerSeen: 'Spieler {seer} hat Spieler {seen} bereits getroffen',
    onPlayerDead: 'Spieler {player} ist ausgeschieden',
    onNumberOfSoldiers: 'Spieler {player} hat Soldaten: mindestens {count}',
    onExternal: 'die Regeln haben diesem Spieler das Signal {signal} gesendet',
  },
  tasks: {
    defend: '{condition}: verteidige das Gebiet {area} mit {min} bis {max} Soldaten, Gewicht {priority}',
    attack:
      '{condition}: greife das Gebiet {area} mit {min} bis {max} Soldaten an, Gewicht {priority}, Sammelpunkt {rally}, Haltung: {soldierStance}',
    createCreatures:
      '{condition}: dieser Spieler erhält {count} × {job} am Punkt {point}[, Stamm: {tribe}][, Gruppe: {group}]',
    changeDiplomacy: '{condition}: Verhältnis zu Spieler {player}: {stance}, einmal',
    selfDestroyPlayer: '{condition}: dieser Spieler entlässt alle seine Leute, einmal',
  },
  flags: {
    sticky: ' und bleibt erfüllt, sobald er es war',
    enemiesOnly: ' (nur Feinde)',
    soldiersOnly: ' (nur Soldaten)',
    finishedOnly: ' (ohne Baustellen)',
    raised: ' (beim Start gesendet)',
    once: ', einmal',
  },
  modes: {
    all: 'alle sind erfüllt',
    any: 'eine ist erfüllt',
    not: 'nicht erfüllt ist',
    either: 'genau eine von zweien ist erfüllt',
    never: 'nie (eine Verknüpfung, die das Spiel nicht kennt)',
  },
  when: {
    lasting: 'solange {condition}',
    once: 'wenn {condition}',
    alwaysLasting: 'das ganze Spiel über',
    alwaysOnce: 'sofort',
    never: 'nie',
  },
  values: {
    condition: 'Bedingung {number}',
    always: 'immer',
    never: 'nie',
    missingCondition: 'eine Bedingung, die der Plan nicht hat',
    anyPlayer: 'ein anderer Spieler',
    anyHouse: 'beliebiges Gebäude',
    noSignal: 'kein Signal',
    stanceNone: 'keine Haltung',
    stanceFlee: 'Flucht',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['plan'];
