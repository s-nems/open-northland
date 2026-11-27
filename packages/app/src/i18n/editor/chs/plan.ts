import type { EditorMessages } from '../eng/index.js';

/** 玩家电脑计划的句子（RULES.md 第 6 节）。 */
export const planVocabulary = {
  conditions: {
    true: '始终',
    onTime: '地图开始后已过 {ticks}',
    onTimer: '先有 {delayTicks} 不满足，之后轮流：{activeTicks} 满足，{inactiveTicks} 不满足',
    onConditions: '{mode}：{slots}',
    onConditionChangeDelayed: {
      activation: '{source} 变为满足后已过 {delayTicks}',
      deactivation: '{source} 不再满足后已过 {delayTicks}',
    },
    onDiplomacyChange: '玩家 {from} 对玩家 {to} 持{stance}立场',
    onCreatureInRange: {
      seat: '玩家 {player} 有人在区域 {area} 内',
      any: '{player}有人在区域 {area} 内',
    },
    onHouseInRange: {
      seat: '玩家 {player} 在区域 {area} 内有：{houseType}',
      any: '{player}在区域 {area} 内有：{houseType}',
    },
    onPlayerSeen: '玩家 {seer} 已遇到玩家 {seen}',
    onPlayerDead: '玩家 {player} 已出局',
    onNumberOfSoldiers: '玩家 {player} 的士兵：至少 {count} 名',
    onExternal: '规则已向这名玩家发出信号 {signal}',
  },
  tasks: {
    defend: '{condition}：用 {min} 到 {max} 名士兵防守区域 {area}，权重 {priority}',
    attack:
      '{condition}：用 {min} 到 {max} 名士兵进攻区域 {area}，权重 {priority}，在点 {rally} 集合，姿态：{soldierStance}',
    createCreatures:
      '{condition}：这名玩家在点 {point} 获得 {count} × {job}[，部族：{tribe}][，群组：{group}]',
    changeDiplomacy: '{condition}：对玩家 {player} 的立场：{stance}，一次',
    selfDestroyPlayer: '{condition}：这名玩家放走自己的所有人，一次',
  },
  flags: {
    sticky: '，满足过一次后一直满足',
    enemiesOnly: '（仅敌人）',
    soldiersOnly: '（仅士兵）',
    finishedOnly: '（不算工地）',
    raised: '（开始时已发出）',
    once: '，一次',
  },
  modes: {
    all: '全部满足',
    any: '其中之一满足',
    not: '不满足',
    either: '两者中恰好一个满足',
    never: '从不（游戏不认识的组合方式）',
  },
  when: {
    lasting: '当 {condition} 时一直',
    once: '在 {condition} 时',
    alwaysLasting: '整局游戏',
    alwaysOnce: '立即',
    never: '从不',
  },
  values: {
    condition: '条件 {number}',
    always: '始终',
    never: '从不',
    missingCondition: '计划中没有的条件',
    anyPlayer: '其他玩家',
    anyHouse: '任意建筑',
    noSignal: '没有信号',
    stanceNone: '无姿态',
    stanceFlee: '逃跑',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['plan'];
