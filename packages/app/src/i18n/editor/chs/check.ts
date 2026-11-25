import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '检查',
  summary: '游戏能否载入地图，以及哪些地方值得修改。',
  previous: '上一个',
  next: '下一个',
  previousTip: '上一个问题（Shift + F8）',
  nextTip: '下一个问题（F8）',
  at: '第{at}个，共{count}个',
  listed: '列表中共{count}个',
  none: '没有问题',
  sections: {
    blocks: { title: '无法游戏', note: '在你修正之前，游戏不会载入这张地图。' },
    warning: { title: '值得检查', note: '游戏会载入地图。如果本该如此，请把这条提示标为有意为之。' },
    todo: { title: '第一次游戏前要做的事', note: '这些不是错误，只是新地图的后续步骤。' },
    intended: { title: '有意为之', note: '它们不计入提示。标记保存在地图中。' },
  },
  stage: '阶段{stage}',
  intended: '有意为之',
  intendedAll: '有意为之（全部）',
  intendedTip: '它会以暗色留在列表中，不再计入提示',
  intendedAllTip: '一次标记所有这些提示。它们会以暗色留在列表中，不再计入提示',
  unmark: '取消标记',
  showEach: '逐个显示（{count}）',
  foldEach: '收起列表',
  clear: '没有需要修正的地方。地图可以开始游戏了。',
  notRunning:
    '地图检查功能仍在制作中。这里将列出导致游戏无法载入地图的问题和值得检查的地方，每一行都会带你去修正。',
  trail: '检查：第{at}个，共{count}个',
  backToList: '返回列表',
  emptyList: '问题列表是空的。',
  notRunningWalk: '地图检查功能仍在制作中，所以没有可以逐个查看的列表。',
} as const satisfies EditorMessages['check'];
