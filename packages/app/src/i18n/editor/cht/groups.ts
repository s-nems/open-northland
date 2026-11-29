import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const groups = {
  intro: {
    title: '群組',
    text: '群組是規則所涉及的一批有名稱的人、建築、載具或動物：規則派遣群組、清點群組，或檢查其中是否還有人活著。從清單中選擇一個群組，或新建一個。',
  },
  sections: {
    people: { title: '人員', none: '地圖上還沒有人員群組。' },
    buildings: { title: '建築', none: '地圖上還沒有建築群組。' },
    vehicles: { title: '載具', none: '地圖上還沒有載具群組。' },
    animals: { title: '動物', none: '地圖上還沒有動物群組。' },
  },
  addMenu: {
    people: {
      name: 'Group of people',
      hint: 'Rules send them on, count them or check that they live.',
    },
    buildings: {
      name: 'Group of buildings',
      hint: 'Rules count them, add goods to them or check that they stand.',
    },
    vehicles: {
      name: 'Group of vehicles',
      hint: 'Rules send them on or check that they are there.',
    },
    animals: {
      name: 'Group of animals',
      hint: 'Rules count them or check that they live.',
    },
  },
  name: '群組名稱',
  unnamed: '未命名的群組',
  emptyAtStart: '開局時為空，由規則填充',
  empty: '開局時為空',
  about: '名稱只有作者能看到：規則語句用它來稱呼這個群組。',
  leads: {
    people:
      '群組包括你在這裡指定的、放置在地圖上的人，以及帶有「群組」欄位的規則建立的人。規則派遣他們、清點他們，或檢查他們是否還活著。',
    buildings:
      '群組包括你在這裡指定的、放置在地圖上的建築，以及帶有「群組」欄位的規則建造的建築。規則清點它們、為其補充貨物，或檢查它們是否還在。',
    vehicles:
      '群組包括你在這裡指定的、放置在地圖上的載具，以及帶有「群組」欄位的規則建立的載具。規則派遣它們，或檢查它們是否還在。',
    animals:
      '群組包括你在這裡指定的、放置在地圖上的動物，以及帶有「群組」欄位的規則建立的動物。規則清點它們，或檢查它們是否還活著。',
  },
  members: {
    people: anyCount('地圖上：{count} 人。'),
    buildings: anyCount('地圖上：{count} 座建築。'),
    vehicles: anyCount('地圖上：{count} 輛載具。'),
    animals: anyCount('地圖上：{count} 隻動物。'),
  },
  nobody: {
    people: '地圖上沒有人屬於這個群組。',
    buildings: '地圖上沒有建築屬於這個群組。',
    vehicles: '地圖上沒有載具屬於這個群組。',
    animals: '地圖上沒有動物屬於這個群組。',
  },
  filled: '由規則填充。',
  pickNote: {
    people: '在地圖上逐一點擊應屬於群組的人；點擊群組中的人會將其移出。按 Esc 結束。',
    buildings: '在地圖上逐一點擊應屬於群組的建築；點擊群組中的建築會將其移出。按 Esc 結束。',
    vehicles: '在地圖上逐一點擊應屬於群組的載具；點擊群組中的載具會將其移出。按 Esc 結束。',
    animals: '在地圖上逐一點擊應屬於群組的動物；點擊群組中的動物會將其移出。按 Esc 結束。',
  },
  emptyGroup: '清空群組',
  emptied: '群組 {group}在地圖上已沒有成員。',
  sharedNumber: '群組 {other} 也使用編號 {number}：遊戲無法區分它們。',
  usedBy: '使用它的規則',
  unused: '沒有規則使用這個群組。',
  computer: '電腦計畫也使用它：{seats}。',
  deleting: {
    title: '刪除群組 {name}？',
    confirm: '刪除群組',
    deleted: '已刪除群組 {name}。',
    lines: anyCount('規則中有 {count} 行使用它。'),
    members: anyCount('地圖上的 {count} 個成員將不再屬於任何群組。'),
    views: anyCount('{count} map views in the briefings show this group: they go with it.'),
    computer: '電腦計畫（{seats}）將失去這個群組。',
  },
} as const satisfies EditorMessages['rules']['groups'];
