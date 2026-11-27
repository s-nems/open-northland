import type { EditorMessages } from '../eng/index.js';

/** Le frasi del piano del computer di un giocatore (RULES.md, sezione 6). */
export const planVocabulary = {
  conditions: {
    true: 'sempre',
    onTime: "dall'inizio della mappa è passato {ticks}",
    onTimer:
      'prima non soddisfatta per {delayTicks}, poi a turno: soddisfatta per {activeTicks}, non soddisfatta per {inactiveTicks}',
    onConditions: '{mode}: {slots}',
    onConditionChangeDelayed: {
      activation: 'è passato {delayTicks} da quando {source} è diventata soddisfatta',
      deactivation: 'è passato {delayTicks} da quando {source} non è più soddisfatta',
    },
    onDiplomacyChange: 'il giocatore {from} ha un atteggiamento {stance} verso il giocatore {to}',
    onCreatureInRange: {
      seat: "qualcuno del giocatore {player} è nell'area {area}",
      any: "{player} ha qualcuno nell'area {area}",
    },
    onHouseInRange: {
      seat: "il giocatore {player} ha nell'area {area}: {houseType}",
      any: "{player} ha nell'area {area}: {houseType}",
    },
    onPlayerSeen: 'il giocatore {seer} ha già incontrato il giocatore {seen}',
    onPlayerDead: 'il giocatore {player} è stato eliminato',
    onNumberOfSoldiers: 'il giocatore {player} ha soldati: almeno {count}',
    onExternal: 'le regole hanno inviato a questo giocatore il segnale {signal}',
  },
  tasks: {
    defend: "{condition}: difendi l'area {area} con da {min} a {max} soldati, peso {priority}",
    attack:
      "{condition}: attacca l'area {area} con da {min} a {max} soldati, peso {priority}, raduno al punto {rally}, atteggiamento: {soldierStance}",
    createCreatures:
      '{condition}: questo giocatore riceve {count} × {job} al punto {point}[, tribù: {tribe}][, gruppo: {group}]',
    changeDiplomacy: '{condition}: atteggiamento verso il giocatore {player}: {stance}, una volta',
    selfDestroyPlayer: '{condition}: questo giocatore lascia andare tutta la sua gente, una volta',
  },
  flags: {
    sticky: ' e resta soddisfatta una volta che lo è stata',
    enemiesOnly: ' (solo nemici)',
    soldiersOnly: ' (solo soldati)',
    finishedOnly: ' (senza cantieri)',
    raised: " (inviato all'inizio)",
    once: ', una volta',
  },
  modes: {
    all: 'sono soddisfatte tutte',
    any: 'è soddisfatta una',
    not: 'non è soddisfatta',
    either: 'è soddisfatta esattamente una delle due',
    never: 'mai (un modo di unire che il gioco non conosce)',
  },
  when: {
    lasting: 'finché {condition}',
    once: 'quando {condition}',
    alwaysLasting: 'per tutta la partita',
    alwaysOnce: 'subito',
    never: 'mai',
  },
  values: {
    condition: 'condizione {number}',
    always: 'sempre',
    never: 'mai',
    missingCondition: 'una condizione che il piano non ha',
    anyPlayer: 'un altro giocatore',
    anyHouse: 'qualsiasi edificio',
    noSignal: 'nessun segnale',
    stanceNone: 'nessun atteggiamento',
    stanceFlee: 'Fuga',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['plan'];
