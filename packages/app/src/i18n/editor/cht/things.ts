import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: '搜尋',
  searchLabel: '在列表中搜尋',
  searchTip: '在名稱以及每列名稱下方的內容中尋找：位置、地圖上的數量、編號。',
  noMatch: '沒有符合搜尋的內容。',
  noRules: '沒有規則',
  nameEmpty: '名稱不能為空。',
  delete: '刪除',
  showUsers: '在清單中顯示這些規則（{count}）',
  roles: { conditions: '在條件中', actions: '在動作中' },
  computerSeat: '玩家 {seat}',
  computerLater: '電腦的計畫在「玩家」階段中修改，該階段仍在製作中。',
  deleting: {
    keep: '這些行中會留下空欄位：在你填好之前地圖無法開始。',
    cancel: '取消',
  },
} as const satisfies EditorMessages['rules']['things'];
