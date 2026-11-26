import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: '添加',
  noRules: '没有规则',
  nameEmpty: '名称不能为空。',
  delete: '删除',
  showUsers: '在列表中显示这些规则（{count}）',
  roles: { conditions: '在条件中', actions: '在动作中' },
  computerSeat: '玩家 {seat}',
  computerLater: '电脑的计划在“玩家”阶段中修改，该阶段仍在制作中。',
  deleting: {
    keep: '这些行中会留下空字段：在你填好之前地图无法开始。',
    cancel: '取消',
  },
} as const satisfies EditorMessages['rules']['things'];
