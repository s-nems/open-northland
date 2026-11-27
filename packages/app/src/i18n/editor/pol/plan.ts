import type { EditorMessages } from '../eng/index.js';

/** Zdania planu komputera (RULES.md, rozdział 6). */
export const planVocabulary = {
  conditions: {
    true: 'zawsze',
    onTime: 'od startu mapy minęło {ticks}',
    onTimer:
      'najpierw przez {delayTicks} niespełniony, potem na zmianę: przez {activeTicks} spełniony, przez {inactiveTicks} nie',
    onConditions: '{mode}: {slots}',
    onConditionChangeDelayed: {
      activation: 'minęło {delayTicks} od chwili, gdy {source} zaczął być spełniony',
      deactivation: 'minęło {delayTicks} od chwili, gdy {source} przestał być spełniony',
    },
    onDiplomacyChange: 'gracz {from} ma wobec gracza {to} stosunek {stance}',
    onCreatureInRange: {
      seat: 'ktoś gracza {player} jest w obszarze {area}',
      any: '{player} ma kogoś w obszarze {area}',
    },
    onHouseInRange: {
      seat: 'gracz {player} ma w obszarze {area}: {houseType}',
      any: '{player} ma w obszarze {area}: {houseType}',
    },
    onPlayerSeen: 'gracz {seer} spotkał już gracza {seen}',
    onPlayerDead: 'gracz {player} odpadł z gry',
    onNumberOfSoldiers: 'gracz {player} ma żołnierzy: co najmniej {count}',
    onExternal: 'reguły nadały temu graczowi sygnał {signal}',
  },
  tasks: {
    defend: '{condition}: broń obszaru {area}, od {min} do {max} żołnierzy, waga {priority}',
    attack:
      '{condition}: atakuj obszar {area}, od {min} do {max} żołnierzy, waga {priority}, zbiórka w punkcie {rally}, postawa: {soldierStance}',
    createCreatures:
      '{condition}: ten gracz dostaje {count} × {job} w punkcie {point}[, plemię: {tribe}][, grupa: {group}]',
    changeDiplomacy: '{condition}: stosunek wobec gracza {player}: {stance}, raz',
    selfDestroyPlayer: '{condition}: ten gracz puszcza wolno wszystkich swoich ludzi, raz',
  },
  flags: {
    sticky: ' i zostaje spełniony, gdy raz był',
    enemiesOnly: ' (tylko wrogowie)',
    soldiersOnly: ' (tylko żołnierze)',
    finishedOnly: ' (bez placów budowy)',
    raised: ' (nadany na starcie)',
    once: ', raz',
  },
  modes: {
    all: 'spełnione są wszystkie',
    any: 'spełniony jest któryś',
    not: 'niespełniony jest',
    either: 'spełniony jest dokładnie jeden z dwóch',
    never: 'nigdy (sposób łączenia, którego gra nie zna)',
  },
  when: {
    lasting: 'dopóki {condition}',
    once: 'gdy {condition}',
    alwaysLasting: 'przez całą grę',
    alwaysOnce: 'od razu',
    never: 'nigdy',
  },
  values: {
    condition: 'warunek {number}',
    always: 'zawsze',
    never: 'nigdy',
    missingCondition: 'warunek, którego nie ma w planie',
    anyPlayer: 'inny gracz',
    anyHouse: 'dowolny budynek',
    noSignal: 'żaden sygnał',
    stanceNone: 'brak postawy',
    stanceFlee: 'Ucieczka',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['plan'];
