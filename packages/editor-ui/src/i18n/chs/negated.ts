import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

/** 要求条件都不成立的规则，用这些条件自己的否定说法来读。 */
export const negated = {
  timePassed: '本规则启用后还未过去 {seconds}',
  ruleActive: '规则 {rule} 已停用',
  ruleLastHeld: '规则 {rule} 尚未触发',
  ruleHolds: '规则 {rule} 的条件此刻不成立',
  seatDefenceless: '玩家 {seat} 仍有防御建筑（可开启防御模式的建筑：大本营、兵营、箭塔）',
  seatDefeated: '玩家 {seat} 仍在游戏中',
  peaceHolds: '大厅中设定的和平时间不在持续（已结束，或对局没有设定）',
  inhabitantCount: plural('玩家 {seat} 的居民少于 {count} 名'),
  soldierCount: plural('玩家 {seat} 的士兵少于 {count} 名'),
  personCount: {
    join: plural('玩家 {seat} 职业为{identity}的人少于 {count} 名[，计入的人加入群组 {into}]'),
    leave: plural('玩家 {seat} 职业为{identity}的人少于 {count} 名[，计入的人退出{into}]'),
  },
  housedCount: plural('玩家 {seat} 有住所的成人少于 {count} 名'),
  workerCount: plural('玩家 {seat} 职业为{identity}且有工作场所的人少于 {count} 名'),
  groupGone: {
    people: '群组 {group}中仍有人存活',
    vehicles: '群组 {group}中仍剩有载具',
    buildings: '群组 {group}中仍有建筑矗立',
    animals: '群组 {group}中仍有动物存活',
  },
  casualtyCount: {
    peopleLost: plural('玩家 {seat} 至今死亡的人少于 {count} 人'),
    soldiersLost: plural('玩家 {seat} 至今死亡的士兵少于 {count} 名'),
    peopleKilled: plural('玩家 {seat} 至今杀死的人少于 {count} 人'),
    peopleLostSinceOn: plural('自本规则启用以来，玩家 {seat} 死亡的人少于 {count} 人'),
    soldiersLostSinceOn: plural('自本规则启用以来，玩家 {seat} 死亡的士兵少于 {count} 名'),
    peopleKilledSinceOn: plural('自本规则启用以来，玩家 {seat} 杀死的人少于 {count} 人'),
  },
  animalCount: {
    seat: plural('玩家 {seat} 拥有的{species}少于 {count} 只'),
    wild: plural('地图上野生的{species}少于 {count} 只'),
  },
  seatInArea: '玩家 {seat} 在区域 {area} 内没有任何单位（既无人也无载具）',
  groupInArea: {
    people: '群组 {group}中没有人在区域 {area} 内',
    vehicles: '群组 {group}中没有载具在区域 {area} 内',
  },
  soldierCountInArea: plural('玩家 {seat} 在区域 {area} 内的士兵少于 {count} 名（不计英雄）'),
  civilianCountInArea: plural('玩家 {seat} 在区域 {area} 内的平民少于 {count} 名（不计英雄）'),
  animalCountInArea: {
    seat: plural('玩家 {seat} 在区域 {area} 内的{species}少于 {count} 只'),
    wild: plural('区域 {area} 内野生的{species}少于 {count} 只'),
  },
  seatBuildingRevealed: '玩家 {seat} 尚未发现玩家 {owner} 的任何建筑',
  groupRevealed: {
    people: '群组 {group}中没有人位于玩家 {seat} 已探明的地面上',
    vehicles: '群组 {group}中没有载具位于玩家 {seat} 已探明的地面上',
    buildings: '群组 {group}中没有建筑位于玩家 {seat} 已探明的地面上',
    animals: '群组 {group}中没有动物位于玩家 {seat} 已探明的地面上',
  },
  peopleOnLand: '群组 {people}中没有人与点 {point} 在同一片陆地上',
  vehicleCount: {
    join: plural('玩家 {seat} 拥有的类型为{vehicleType}的载具少于 {count} 辆[，计入的载具加入群组 {into}]'),
    leave: plural('玩家 {seat} 拥有的类型为{vehicleType}的载具少于 {count} 辆[，计入的载具退出{into}]'),
  },
  vehicleCountInArea: plural('玩家 {seat} 在区域 {area} 内类型为{vehicleType}的载具少于 {count} 辆'),
  goodsAmountInVehiclesInArea:
    '玩家 {seat} 在区域 {area} 内类型为{vehicleType}的载具共载有不到 {amount} × {good}',
  peopleAboard: '群组 {people}中并非所有人都已登上群组 {vehicles}的载具',
  buildingCount: {
    join: '玩家 {seat} 拥有不到 {count} × {houseType}（不计工地）[，计入的建筑加入群组 {into}]',
    leave: '玩家 {seat} 拥有不到 {count} × {houseType}（不计工地）[，计入的建筑退出{into}]',
  },
  buildingCountInArea: '玩家 {seat} 在区域 {area} 内拥有不到 {count} × {houseType}（不计工地）',
  tributePaid: '贡品 {tribute}尚未支付',
  buttonPressed: '玩家 {seat} 未点击按钮 {button}',
  questionAnswered: '玩家 {seat} 未在抉择 {question} 中选择选项 {answer}',
  goodsAmountInArea: '区域 {area} 内只有不到 {amount} × {good}（地面上的和玩家 {seat} 建筑库存中的都计入）',
  goodsAmountInBuildingsInArea: '玩家 {seat} 在区域 {area} 内的建筑库存中共有不到 {amount} × {good}',
  goodsAmount: '玩家 {seat} 的库存中只有不到 {amount} × {good}',
  goodsAmountInGroup: {
    vehicles: '群组 {group}的载具共载有不到 {amount} × {good}',
    buildings: '群组 {group}的建筑库存中共有不到 {amount} × {good}',
  },
  tradedGoodsAmount: plural('玩家 {seat} 的商人从玩家 {from} 处取得的物资至今不到 {amount} 件'),
  chestInArea: '区域 {area} 内没有未打开的箱子',
  counterIs: {
    atLeast: '计数器 {counter} 的值小于 {value}',
    atMost: '计数器 {counter} 的值大于 {value}',
    equal: '计数器 {counter} 的值不等于 {value}',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['negated'];
