import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: '搜尋',
  searchLabel: '在清單中搜尋',
  searchTip: '在名稱以及每列名稱下方的內容中尋找：位置、在地圖上的數量、編號。',
  add: '新增',
  addTip: '選擇要新增的內容',
  noMatch: '沒有符合搜尋的內容。',
  noRules: '沒有規則',
  nameEmpty: '名稱不能為空。',
  delete: '刪除',
  showUsers: '在清單中顯示（{count}）',
  explain: '說明：{name}',
  explainThing: '這是什麼？',
  roles: { conditions: '在條件中', actions: '在動作中' },
  deleting: {
    keep: '這些行會留下空欄位：填好之前，地圖無法開始遊戲。',
    cancel: '取消',
  },
} as const satisfies EditorMessages['rules']['things'];
