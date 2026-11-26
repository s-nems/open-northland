import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const groups = {
  intro: {
    title: '群組',
    text: '群組是規則所涉及的、有名稱的一群人、建築、載具或動物：規則讓群組繼續行進、清點它，或檢查其中是否還有人活著。從清單中選擇一個群組，或新增新的。',
  },
  sections: {
    people: { title: '人', label: '人的群組', none: '地圖還沒有人的群組。' },
    buildings: { title: '建築', label: '建築群組', none: '地圖還沒有建築群組。' },
    vehicles: { title: '載具', label: '載具群組', none: '地圖還沒有載具群組。' },
    animals: { title: '動物', label: '動物群組', none: '地圖還沒有動物群組。' },
  },
  addTips: {
    people: '新增人的群組',
    buildings: '新增建築群組',
    vehicles: '新增載具群組',
    animals: '新增動物群組',
  },
  name: '群組名稱',
  unnamed: '未命名的群組',
  emptyAtStart: '開局時為空，由規則填充',
  empty: '開局時為空',
  about: '名稱只有作者能看到：規則的句子用它稱呼這個群組。',
  leads: {
    people:
      '群組包括你在這裡指定的、地圖上放置的人，以及帶有「群組」欄位的規則建立的人。規則讓他們繼續行進、清點他們，或檢查他們是否活著。',
    buildings:
      '群組包括你在這裡指定的、地圖上放置的建築，以及帶有「群組」欄位的規則建造的建築。規則清點它們、向其中新增貨物，或檢查它們是否還在。',
    vehicles:
      '群組包括你在這裡指定的、地圖上放置的載具，以及帶有「群組」欄位的規則建立的載具。規則讓它們繼續行進，或檢查它們是否還在。',
    animals:
      '群組包括你在這裡指定的、地圖上放置的動物，以及帶有「群組」欄位的規則建立的動物。規則清點它們，或檢查它們是否活著。',
  },
  members: {
    people: anyCount('地圖上：{count} 人。'),
    buildings: anyCount('地圖上：{count} 座建築。'),
    vehicles: anyCount('地圖上：{count} 輛載具。'),
    animals: anyCount('地圖上：{count} 只動物。'),
  },
  nobody: {
    people: '地圖上沒有任何成員屬於這個群組。',
    buildings: '地圖上沒有任何成員屬於這個群組。',
    vehicles: '地圖上沒有任何成員屬於這個群組。',
    animals: '地圖上沒有任何成員屬於這個群組。',
  },
  filled: '由規則填充。',
  pickNote: {
    people: '在地圖上點擊應屬於群組的物件；點擊群組中的成員會將其移出。按 Esc 結束。',
    buildings: '在地圖上點擊應屬於群組的物件；點擊群組中的成員會將其移出。按 Esc 結束。',
    vehicles: '在地圖上點擊應屬於群組的物件；點擊群組中的成員會將其移出。按 Esc 結束。',
    animals: '在地圖上點擊應屬於群組的物件；點擊群組中的成員會將其移出。按 Esc 結束。',
  },
  emptyGroup: '移出群組中的所有成員',
  emptied: '群組 {group} 在地圖上已沒有成員。',
  sharedNumber: '群組 {other} 也使用編號 {number}：遊戲無法區分它們。',
  advanced: '高級',
  number:
    '遊戲把這個群組稱為編號 {number}。編號由編輯器或原始地圖給出。規則和電腦的計畫按名稱指向群組，所以無需更改編號。',
  usedBy: '使用它的規則',
  unused: '沒有規則使用這個群組。',
  computer: '電腦的計畫也使用它：{seats}。',
  deleting: {
    title: '刪除群組 {name}？',
    confirm: '刪除群組',
    deleted: '已刪除群組 {name}。',
    lines: anyCount('規則中有 {count} 行使用它。'),
    members: anyCount('地圖上的 {count} 個成員將不再屬於任何群組。'),
    computer: '電腦的計畫（{seats}）會失去這個群組。',
  },
} as const satisfies EditorMessages['rules']['groups'];
