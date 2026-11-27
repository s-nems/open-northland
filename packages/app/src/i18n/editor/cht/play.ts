import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: '開始遊戲',
  tip: '儲存地圖並在其上開始一局普通遊戲（F5）',
  refused: {
    title: '這張地圖還不能玩',
    count: {
      one: '遊戲不會載入這張地圖：{count} 個問題。',
      few: '遊戲不會載入這張地圖：{count} 個問題。',
      many: '遊戲不會載入這張地圖：{count} 個問題。',
    },
    more: {
      one: '還有 {count} 個問題。',
      few: '還有 {count} 個問題。',
      many: '還有 {count} 個問題。',
    },
    note: '提醒和缺少的地圖簡介不會妨礙遊戲。',
    cancel: '取消',
    openCheck: '開啟檢查',
  },
  returned: '地圖與開局前儲存的一樣。復原記錄重新開始。',
  start: {
    title: '在這張地圖上遊戲',
    body: '編輯器會儲存地圖並開啟普通的遊戲開局：像在任何地圖上一樣選擇玩家和對局設定。這就是遊戲本身，沒有測試模式。',
    copy: '這份副本會以「{name}」進入「我的地圖」。遊戲的地圖保持不變。',
    human: '在這個劇本中你扮演「{name}」（玩家 {seat}，大廳中為玩家 {lobby}）。',
    back: '返回方法：在遊戲中按 Esc，並在遊戲選單中選擇「返回編輯器」。編輯器會在同一個階段開啟。',
    cancel: '取消',
    confirm: '儲存並開始遊戲',
  },
} as const satisfies EditorMessages['shell']['play'];
