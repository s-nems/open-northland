import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: '地圖編輯器',
  underConstruction: '編輯器仍在製作中，目前還不能在這裡修改地圖。',
  firstScreen: '這裡將顯示第一個畫面：空白地圖，或遊戲中地圖的副本。',
  mapNamed: '網址指向地圖「{map}」。編輯器還不能開啟地圖。',
  stages: '工作階段：{stages}',
} as const satisfies EditorMessages['shell'];
