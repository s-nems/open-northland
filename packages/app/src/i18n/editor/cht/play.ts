import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: '開始遊戲',
  tip: 'Checks the map, saves it once you confirm and starts an ordinary game on it (F5)',
  refused: {
    title: '這張地圖還不能玩',
    count: {
      one: '遊戲無法載入這張地圖：有 {count} 個問題。',
      few: '遊戲無法載入這張地圖：有 {count} 個問題。',
      many: '遊戲無法載入這張地圖：有 {count} 個問題。',
    },
    more: {
      one: '還有 {count} 個問題。',
      few: '還有 {count} 個問題。',
      many: '還有 {count} 個問題。',
    },
    note: '提醒和缺少的地圖簡介不會妨礙遊戲。',
    cancel: '取消',
    openCheck: '開啟「檢查」',
  },
  returned: '地圖與開始遊戲前儲存時一樣。復原紀錄從頭開始。',
  start: {
    title: '在這張地圖上開始遊戲',
    body: '編輯器會儲存地圖，並開啟普通的遊戲開局介面：像在任何地圖上一樣選擇玩家和對局設定。這就是正式遊戲，沒有測試模式。',
    copy: '這份副本會以「{name}」為名進入「我的地圖」。遊戲中的原地圖保持不變。',
    human: '在這個劇本中，你將扮演「{name}」（玩家 {seat}，在大廳中是玩家 {lobby}）。',
    back: '返回方法：在遊戲中按 Esc，並在遊戲選單中選擇「返回編輯器」。編輯器會在同一個階段開啟。',
    cancel: '取消',
    confirm: '儲存並開始遊戲',
  },
} as const satisfies EditorMessages['shell']['play'];
