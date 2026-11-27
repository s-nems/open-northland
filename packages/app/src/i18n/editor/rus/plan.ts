import type { EditorMessages } from '../eng/index.js';

/** Предложения плана компьютера игрока (RULES.md, раздел 6). */
export const planVocabulary = {
  conditions: {
    true: 'всегда',
    onTime: 'с начала карты прошло {ticks}',
    onTimer:
      'сначала {delayTicks} не выполнено, затем по очереди: {activeTicks} выполнено, {inactiveTicks} нет',
    onConditions: '{mode}: {slots}',
    onConditionChangeDelayed: {
      activation: 'прошло {delayTicks} с тех пор, как {source} стало выполняться',
      deactivation: 'прошло {delayTicks} с тех пор, как {source} перестало выполняться',
    },
    onDiplomacyChange: 'у игрока {from} к игроку {to} настрой {stance}',
    onCreatureInRange: {
      seat: 'кто-то из игрока {player} находится в области {area}',
      any: '{player} имеет кого-то в области {area}',
    },
    onHouseInRange: {
      seat: 'у игрока {player} есть в области {area}: {houseType}',
      any: '{player} имеет в области {area}: {houseType}',
    },
    onPlayerSeen: 'игрок {seer} уже встретил игрока {seen}',
    onPlayerDead: 'игрок {player} выбыл из игры',
    onNumberOfSoldiers: 'у игрока {player} солдат: не меньше {count}',
    onExternal: 'правила подали этому игроку сигнал {signal}',
  },
  tasks: {
    defend: '{condition}: защищай область {area} силами от {min} до {max} солдат, вес {priority}',
    attack:
      '{condition}: атакуй область {area} силами от {min} до {max} солдат, вес {priority}, сбор в точке {rally}, стойка: {soldierStance}',
    createCreatures:
      '{condition}: этот игрок получает {count} × {job} в точке {point}[, племя: {tribe}][, группа: {group}]',
    changeDiplomacy: '{condition}: настрой к игроку {player}: {stance}, один раз',
    selfDestroyPlayer: '{condition}: этот игрок отпускает всех своих людей, один раз',
  },
  flags: {
    sticky: ' и остаётся выполненным, если уже выполнялось',
    enemiesOnly: ' (только враги)',
    soldiersOnly: ' (только солдаты)',
    finishedOnly: ' (без строек)',
    raised: ' (подан при старте)',
    once: ', один раз',
  },
  modes: {
    all: 'выполнены все',
    any: 'выполнено одно из',
    not: 'не выполнено',
    either: 'выполнено ровно одно из двух',
    never: 'никогда (способ объединения, которого игра не знает)',
  },
  when: {
    lasting: 'пока {condition}',
    once: 'когда {condition}',
    alwaysLasting: 'всю игру',
    alwaysOnce: 'сразу',
    never: 'никогда',
  },
  values: {
    condition: 'условие {number}',
    always: 'всегда',
    never: 'никогда',
    missingCondition: 'условие, которого нет в плане',
    anyPlayer: 'другой игрок',
    anyHouse: 'любое здание',
    noSignal: 'никакой сигнал',
    stanceNone: 'без стойки',
    stanceFlee: 'Бегство',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['plan'];
