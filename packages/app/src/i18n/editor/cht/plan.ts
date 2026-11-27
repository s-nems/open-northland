import type { EditorMessages } from '../eng/index.js';

/** 玩家電腦計畫的句子（RULES.md 第 6 節）。 */
export const planVocabulary = {
  conditions: {
    true: '始終',
    onTime: '地圖開始後已過 {ticks}',
    onTimer: '先有 {delayTicks} 不滿足，之後輪流：{activeTicks} 滿足，{inactiveTicks} 不滿足',
    onConditions: '{mode}：{slots}',
    onConditionChangeDelayed: {
      activation: '{source} 變為滿足後已過 {delayTicks}',
      deactivation: '{source} 不再滿足後已過 {delayTicks}',
    },
    onDiplomacyChange: '玩家 {from} 對玩家 {to} 持{stance}立場',
    onCreatureInRange: {
      seat: '玩家 {player} 有人在區域 {area} 內',
      any: '{player}有人在區域 {area} 內',
    },
    onHouseInRange: {
      seat: '玩家 {player} 在區域 {area} 內有：{houseType}',
      any: '{player}在區域 {area} 內有：{houseType}',
    },
    onPlayerSeen: '玩家 {seer} 已遇到玩家 {seen}',
    onPlayerDead: '玩家 {player} 已出局',
    onNumberOfSoldiers: '玩家 {player} 的士兵：至少 {count} 名',
    onExternal: '規則已向這名玩家發出訊號 {signal}',
  },
  tasks: {
    defend: '{condition}：用 {min} 到 {max} 名士兵防守區域 {area}，權重 {priority}',
    attack:
      '{condition}：用 {min} 到 {max} 名士兵進攻區域 {area}，權重 {priority}，在點 {rally} 集合，姿態：{soldierStance}',
    createCreatures:
      '{condition}：這名玩家在點 {point} 獲得 {count} × {job}[，部族：{tribe}][，群組：{group}]',
    changeDiplomacy: '{condition}：對玩家 {player} 的立場：{stance}，一次',
    selfDestroyPlayer: '{condition}：這名玩家放走自己的所有人，一次',
  },
  flags: {
    sticky: '，滿足過一次後一直滿足',
    enemiesOnly: '（僅敵人）',
    soldiersOnly: '（僅士兵）',
    finishedOnly: '（不算工地）',
    raised: '（開始時已發出）',
    once: '，一次',
  },
  modes: {
    all: '全部滿足',
    any: '其中之一滿足',
    not: '不滿足',
    either: '兩者中恰好一個滿足',
    never: '從不（遊戲不認識的組合方式）',
  },
  when: {
    lasting: '當 {condition} 時一直',
    once: '在 {condition} 時',
    alwaysLasting: '整局遊戲',
    alwaysOnce: '立即',
    never: '從不',
  },
  values: {
    condition: '條件 {number}',
    always: '始終',
    never: '從不',
    missingCondition: '計畫中沒有的條件',
    anyPlayer: '其他玩家',
    anyHouse: '任意建築',
    noSignal: '沒有訊號',
    stanceNone: '無姿態',
    stanceFlee: '逃跑',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['plan'];
