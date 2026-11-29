import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const places = {
  intro: {
    title: '地點',
    text: '點、區域和方形區域是地圖上有名稱的地點，供規則引用。從清單中選擇一個，或新建一個：先在地圖上指定它，再為它命名。',
  },
  sections: {
    point: { title: '點', none: '地圖還沒有點。' },
    area: { title: '區域', none: '地圖還沒有區域。' },
    square: { title: '方形區域', none: '地圖還沒有方形區域。' },
  },
  addTips: {
    point: '在地圖上點擊點的位置，然後為它命名。',
    area: '在地圖上點擊區域的中心並拖曳以設定範圍，然後為它命名。',
    square: '在地圖上點擊方形區域的中心並拖曳以設定半邊長，然後為它命名。',
  },
  addMenu: {
    point: {
      name: 'Point',
      hint: 'One node: a rule places, sends or turns the view there.',
    },
    area: {
      name: 'Area',
      hint: 'A circle round a centre: a rule checks who stands in it, or uncovers it.',
    },
    square: {
      name: 'Square',
      hint: 'A square round a centre: a rule changes the weather in it.',
    },
  },
  unnamed: { point: '未命名的點', area: '未命名的區域', square: '未命名的方形區域' },
  usedIn: { one: '用於規則 {rule}', more: '用於規則 {rule} 等' },
  names: { point: '點的名稱', area: '區域的名稱', square: '方形區域的名稱' },
  offMap: '{where}，在地圖之外',
  about: '名稱只有作者能看到：規則語句用它來稱呼這個地點。',
  leads: {
    point: '點是地圖上的一個節點。規則在這裡放置人、建築或箱子，把人派到這裡，或把玩家的視角移到這裡。',
    area: '區域由中心和範圍構成：離中心不超過範圍的每一格都在其中，邊緣也算。規則檢查誰站在其中，或為玩家探明它。',
    square: '方形區域由中心和半邊長構成：半邊長是從中心向每個方向延伸的節點數。規則在其中改變天氣。',
  },
  offMapWarning: '這個地點在地圖之外，所以規則在其中找不到任何東西。請輸入位置，或在地圖上重新指定它。',
  sizes: { area: '範圍', square: '半邊長' },
  sizeTip:
    'From 0. A rule reaches the hexes no farther than the size; a computer plan’s condition and a tint reach a little less.',
  wholeMap: 'Whole map',
  wholeMapValue: 'whole map',
  wholeMapTip:
    'The place reaches every hex of the map wherever its centre lies. Switched off, it gets back the size it had.',
  centreOnly:
    'A range of 0 holds the centre hex alone in a rule, and nothing in a computer plan’s condition. Careful: "reveal area" reveals the whole map for such an area.',
  repick: '在地圖上重新指定',
  repickBanners: {
    point: '在地圖上指定點 {name} 的新位置',
    area: '在地圖上指定區域 {name} 的新中心',
    square: '在地圖上指定方形區域 {name} 的新中心',
  },
  repickTips: {
    point: '點擊新位置。使用這個點的規則會隨之更新。',
    area: '點擊新中心，或從中心拖曳以同時設定範圍。使用這個區域的規則會隨之更新。',
    square: '點擊新中心，或從中心拖曳以同時設定半邊長。使用這個方形區域的規則會隨之更新。',
  },
  usedBy: '使用它的規則',
  unused: {
    point: '沒有規則使用這個點。',
    area: '沒有規則使用這個區域。',
    square: '沒有規則使用這個方形區域。',
  },
  computer: '電腦計畫也使用它：{seats}。',
  deleting: {
    titles: {
      point: '刪除點 {name}？',
      area: '刪除區域 {name}？',
      square: '刪除方形區域 {name}？',
    },
    confirms: { point: '刪除點', area: '刪除區域', square: '刪除方形區域' },
    deleted: {
      point: '已刪除點 {name}。',
      area: '已刪除區域 {name}。',
      square: '已刪除方形區域 {name}。',
    },
    lines: anyCount('規則中有 {count} 行使用它。'),
    computer: '電腦計畫（{seats}）將失去這個地點：相應欄位會留空。',
  },
} as const satisfies EditorMessages['rules']['places'];
