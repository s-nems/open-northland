import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: '搜索',
  searchLabel: '在列表中搜索',
  searchTip: '在名称以及每行名称下方的内容中查找：位置、在地图上的数量、编号。',
  add: 'Add',
  addTip: 'Choose what to add',
  noMatch: '没有符合搜索的内容。',
  noRules: '没有规则',
  nameEmpty: '名称不能为空。',
  delete: '删除',
  showUsers: '在列表中显示这些规则（{count}）',
  roles: { conditions: '在条件中', actions: '在动作中' },
  deleting: {
    keep: '这些行会留下空字段：填好之前，地图无法开始游戏。',
    cancel: '取消',
  },
} as const satisfies EditorMessages['rules']['things'];
