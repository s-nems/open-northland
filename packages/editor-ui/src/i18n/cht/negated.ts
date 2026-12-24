import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

/** 要求條件都不成立的規則，用這些條件自己的否定說法來讀。 */
export const negated = {
  timePassed: '本規則啟用後還未過去 {seconds}',
  ruleActive: '規則 {rule} 已停用',
  ruleLastHeld: '規則 {rule} 尚未觸發',
  ruleHolds: '規則 {rule} 的條件此刻不成立',
  seatDefenceless: '玩家 {seat} 仍有防禦建築（可啟動防禦模式的建築：大本營、兵營、箭塔）',
  seatDefeated: '玩家 {seat} 仍在遊戲中',
  peaceHolds: '大廳中設定的和平時間不在持續（已結束，或對局沒有設定）',
  inhabitantCount: plural('玩家 {seat} 的居民少於 {count} 名'),
  soldierCount: plural('玩家 {seat} 的士兵少於 {count} 名'),
  personCount: {
    join: plural('玩家 {seat} 職業為{identity}的人少於 {count} 名[，計入的人加入群組 {into}]'),
    leave: plural('玩家 {seat} 職業為{identity}的人少於 {count} 名[，計入的人退出{into}]'),
  },
  housedCount: plural('玩家 {seat} 有住所的成人少於 {count} 名'),
  workerCount: plural('玩家 {seat} 職業為{identity}且有工作地點的人少於 {count} 名'),
  groupGone: {
    people: '群組 {group}中仍有人存活',
    vehicles: '群組 {group}中仍剩有載具',
    buildings: '群組 {group}中仍有建築矗立',
    animals: '群組 {group}中仍有動物存活',
  },
  casualtyCount: {
    peopleLost: plural('玩家 {seat} 至今死亡的人少於 {count} 人'),
    soldiersLost: plural('玩家 {seat} 至今死亡的士兵少於 {count} 名'),
    peopleKilled: plural('玩家 {seat} 至今殺死的人少於 {count} 人'),
    peopleLostSinceOn: plural('自本規則啟用以來，玩家 {seat} 死亡的人少於 {count} 人'),
    soldiersLostSinceOn: plural('自本規則啟用以來，玩家 {seat} 死亡的士兵少於 {count} 名'),
    peopleKilledSinceOn: plural('自本規則啟用以來，玩家 {seat} 殺死的人少於 {count} 人'),
  },
  animalCount: {
    seat: plural('玩家 {seat} 擁有的{species}少於 {count} 隻'),
    wild: plural('地圖上野生的{species}少於 {count} 隻'),
  },
  seatInArea: '玩家 {seat} 在區域 {area} 內沒有任何單位（既無人也無載具）',
  groupInArea: {
    people: '群組 {group}中沒有人在區域 {area} 內',
    vehicles: '群組 {group}中沒有載具在區域 {area} 內',
  },
  soldierCountInArea: plural('玩家 {seat} 在區域 {area} 內的士兵少於 {count} 名（不計英雄）'),
  civilianCountInArea: plural('玩家 {seat} 在區域 {area} 內的平民少於 {count} 名（不計英雄）'),
  animalCountInArea: {
    seat: plural('玩家 {seat} 在區域 {area} 內的{species}少於 {count} 隻'),
    wild: plural('區域 {area} 內野生的{species}少於 {count} 隻'),
  },
  seatBuildingRevealed: '玩家 {seat} 尚未發現玩家 {owner} 的任何建築',
  groupRevealed: {
    people: '群組 {group}中沒有人位於玩家 {seat} 已探索的地面上',
    vehicles: '群組 {group}中沒有載具位於玩家 {seat} 已探索的地面上',
    buildings: '群組 {group}中沒有建築位於玩家 {seat} 已探索的地面上',
    animals: '群組 {group}中沒有動物位於玩家 {seat} 已探索的地面上',
  },
  peopleOnLand: '群組 {people}中沒有人與點 {point} 在同一片陸地上',
  vehicleCount: {
    join: plural('玩家 {seat} 擁有的類型為{vehicleType}的載具少於 {count} 輛[，計入的載具加入群組 {into}]'),
    leave: plural('玩家 {seat} 擁有的類型為{vehicleType}的載具少於 {count} 輛[，計入的載具退出{into}]'),
  },
  vehicleCountInArea: plural('玩家 {seat} 在區域 {area} 內類型為{vehicleType}的載具少於 {count} 輛'),
  goodsAmountInVehiclesInArea:
    '玩家 {seat} 在區域 {area} 內類型為{vehicleType}的載具共載有不到 {amount} × {good}',
  peopleAboard: '群組 {people}中並非所有人都已登上群組 {vehicles}的載具',
  buildingCount: {
    join: '玩家 {seat} 擁有不到 {count} × {houseType}（不計工地）[，計入的建築加入群組 {into}]',
    leave: '玩家 {seat} 擁有不到 {count} × {houseType}（不計工地）[，計入的建築退出{into}]',
  },
  buildingCountInArea: '玩家 {seat} 在區域 {area} 內擁有不到 {count} × {houseType}（不計工地）',
  tributePaid: '貢品 {tribute}尚未支付',
  buttonPressed: '玩家 {seat} 未點擊按鈕 {button}',
  questionAnswered: '玩家 {seat} 未在抉擇 {question} 中選擇選項 {answer}',
  goodsAmountInArea: '區域 {area} 內只有不到 {amount} × {good}（地面上的和玩家 {seat} 建築庫存中的都計入）',
  goodsAmountInBuildingsInArea: '玩家 {seat} 在區域 {area} 內的建築庫存中共有不到 {amount} × {good}',
  goodsAmount: '玩家 {seat} 的庫存中只有不到 {amount} × {good}',
  goodsAmountInGroup: {
    vehicles: '群組 {group}的載具共載有不到 {amount} × {good}',
    buildings: '群組 {group}的建築庫存中共有不到 {amount} × {good}',
  },
  tradedGoodsAmount: plural('玩家 {seat} 的商人從玩家 {from} 處取得的貨物至今不到 {amount} 件'),
  chestInArea: '區域 {area} 內沒有未開啟的箱子',
  counterIs: {
    atLeast: '計數器 {counter} 的值小於 {value}',
    atMost: '計數器 {counter} 的值大於 {value}',
    equal: '計數器 {counter} 的值不等於 {value}',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['negated'];
