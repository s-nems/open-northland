import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: '搜索',
  searchLabel: '在列表中搜索',
  searchTip: '在名称以及每行名称下方的内容中查找：位置、在地图上的数量、编号。',
  add: '添加',
  addTip: '选择要添加的内容',
  noMatch: '没有符合搜索的内容。',
  noRules: '没有规则',
  nameEmpty: '名称不能为空。',
  delete: '删除',
  showUsers: '在列表中显示（{count}）',
  explain: '说明：{name}',
  explainThing: '这是什么？',
  perSeat: '每位玩家各有一份',
  perSeatTip: '每位玩家都有自己的一份。为每位玩家执行的规则读取并修改其玩家的那一份',
  perSeatOption: '由玩家在开局前选择初始值的计数器只能所有人共用一份',
  roles: { conditions: '在条件中', actions: '在动作中' },
  deleting: {
    keep: '这些行会留下空字段：填好之前，地图无法开始游戏。',
    cancel: '取消',
  },
} as const satisfies EditorMessages['rules']['things'];
