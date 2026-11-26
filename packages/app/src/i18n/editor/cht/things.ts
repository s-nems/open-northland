import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: '新增',
  noRules: '沒有規則',
  nameEmpty: '名稱不能為空。',
  delete: '刪除',
  showUsers: '在清單中顯示這些規則（{count}）',
  deleting: {
    keep: '這些行中會留下空欄位：在你填好之前地圖無法開始。',
    cancel: '取消',
  },
} as const satisfies EditorMessages['rules']['things'];
