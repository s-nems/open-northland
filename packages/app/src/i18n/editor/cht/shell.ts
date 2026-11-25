import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: '地圖編輯器',
  underConstruction: '編輯器仍在製作中，目前還不能在這裡修改地圖。',
  firstScreen: '這裡將顯示第一個畫面：空白地圖，或遊戲中地圖的副本。',
  mapUnavailable: '無法開啟地圖「{map}」。',
  mapUnavailableReason: '地圖不存在或已損壞。',
  stages: '工作階段：{stages}',
  position: '位置：{x}, {y}（格）',
  positionOffMap: '位置：地圖外',
  positionNone: '位置：-',
  positionTip: '游標所在的位置，以格計，與規則中的計法相同。一個地塊等於兩格。',
  loadingTip: '按住滑鼠中鍵，或按住空白鍵和滑鼠左鍵，即可移動地圖。滾輪會以游標所在處為中心縮放。',
} as const satisfies EditorMessages['shell'];
