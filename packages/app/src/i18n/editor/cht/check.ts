import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: '檢查',
  summary: '遊戲能否載入地圖，以及哪些地方值得修改。',
  previous: '上一個',
  next: '下一個',
  previousTip: '上一個問題（Shift + F8）',
  nextTip: '下一個問題（F8）',
  at: '第{at}個，共{count}個',
  listed: '清單中共{count}個',
  none: '沒有問題',
  sections: {
    blocks: { title: '無法遊戲', note: '在你修正之前，遊戲不會載入這張地圖。' },
    warning: { title: '值得檢查', note: '遊戲會載入地圖。如果本該如此，請把這條提示標為有意為之。' },
    todo: { title: '第一次遊戲前要做的事', note: '這些不是錯誤，只是新地圖的後續步驟。' },
    intended: { title: '有意為之', note: '它們不計入提示。標記儲存在地圖中。' },
  },
  stage: '階段{stage}',
  intended: '有意為之',
  intendedAll: '有意為之（全部）',
  intendedTip: '它會以暗色留在清單中，不再計入提示',
  intendedAllTip: '一次標記所有這些提示。它們會以暗色留在清單中，不再計入提示',
  unmark: '取消標記',
  showEach: '逐一顯示（{count}）',
  foldEach: '收起清單',
  clear: '沒有需要修正的地方。地圖可以開始遊戲了。',
  notRunning:
    '地圖檢查功能仍在製作中。這裡將列出導致遊戲無法載入地圖的問題和值得檢查的地方，每一行都會帶你去修正。',
  trail: '檢查：第{at}個，共{count}個',
  backToList: '返回清單',
  emptyList: '問題清單是空的。',
  notRunningWalk: '地圖檢查功能仍在製作中，所以沒有可以逐一查看的清單。',
} as const satisfies EditorMessages['check'];
