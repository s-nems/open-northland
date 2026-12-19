import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const places = {
  intro: {
    title: '地點',
    text: '點、區域、方形區域和路線是地圖上有名稱的地點，供規則引用。從清單中選擇一個，或新建一個：先在地圖上指定它，再為它命名。',
  },
  sections: {
    point: { title: '點', none: '地圖還沒有點。' },
    area: { title: '區域', none: '地圖還沒有區域。' },
    square: { title: '方形區域', none: '地圖還沒有方形區域。' },
    route: { title: '路線', none: '地圖還沒有路線。' },
  },
  addTips: {
    point: '在地圖上點擊點的位置，然後為它命名。',
    area: '在地圖上點擊區域的中心並拖曳以設定範圍，然後為它命名。',
    square: '在地圖上點擊方形區域的中心並拖曳以設定半邊長，然後為它命名。',
    route: '在地圖上依次點擊路線的各個點。按 Enter 結束繪製，然後為它命名。',
  },
  addMenu: {
    point: {
      name: '點',
      hint: '一個節點：規則在那裡放置東西、把人派往那裡，或把視角移到那裡。',
    },
    area: {
      name: '區域',
      hint: '圍繞中心的圓形：規則檢查誰站在其中，或揭開它。',
    },
    square: {
      name: '方形區域',
      hint: '圍繞中心的正方形：規則改變其中的天氣。',
    },
    route: {
      name: '路線',
      hint: '按順序經過各點的折線：規則讓一組人或載具沿它行進，電腦的巡邏隊沿它循環巡邏。',
    },
  },
  unnamed: { point: '未命名的點', area: '未命名的區域', square: '未命名的方形區域', route: '未命名的路線' },
  usedIn: { one: '用於規則 {rule}', more: '用於規則 {rule} 等' },
  names: { point: '點的名稱', area: '區域的名稱', square: '方形區域的名稱', route: '路線的名稱' },
  offMap: '{where}，在地圖之外',
  about: '名稱只有作者能看到：規則語句用它來稱呼這個地點。',
  leads: {
    point: '點是地圖上的一個節點。規則在這裡放置人、建築或箱子，把人派到這裡，或把玩家的視角移到這裡。',
    area: '區域由中心和範圍構成：離中心不超過範圍的每一格都在其中，邊緣也算。規則檢查誰站在其中，或為玩家探明它。',
    square: '方形區域由中心和半邊長構成：半邊長是從中心向每個方向延伸的節點數。規則在其中改變天氣。',
    route:
      '路線是按順序經過各點的折線。規則派一個群組沿它行進：每個人從一個點走到下一個點，點與點之間怎麼走由遊戲決定。電腦的巡邏隊沿它一圈又一圈地巡邏。',
  },
  offMapWarning: '這個地點在地圖之外，所以規則在其中找不到任何東西。請輸入位置，或在地圖上重新指定它。',
  sizes: { area: '範圍', square: '半邊長' },
  sizeTip: '從 0 開始。規則所及的格不超過這個大小；電腦計畫的條件和地面著色所及的範圍略小一些。',
  wholeMap: '整張地圖',
  wholeMapValue: '整張地圖',
  wholeMapTip: '無論中心在哪裡，這個位置都覆蓋地圖上的每一格。關閉後，它會恢復原來的大小。',
  centreOnly:
    '範圍為 0 時，在規則中只包括中心那一格，在電腦計畫的條件中則什麼也不包括。注意：對這樣的區域使用「揭開區域」會揭開整張地圖。',
  repick: '在地圖上重新指定',
  seatNodes: {
    title: '各玩家的地點',
    asPlace: '與地點本身相同',
    at: '{x}, {y}',
    pick: '在地圖上指定',
    clear: '與地點相同',
    banner: '在地圖上指定{seat}的地點',
    tip: '點擊該玩家的地點所在位置。其他玩家的地點保持不變。',
  },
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
  follows: {
    label: '跟隨群組',
    none: '固定不動',
    on: '該地點始終位於此群組中在地圖上停留最久的成員所在之處。群組無人在地圖上時，效果不起作用，條件不成立。',
    off: '選擇一個群組，讓地點隨它移動。',
    taken: '有規則移動此地點，或電腦計畫使用它，因此它不能跟隨群組。',
  },
  route: {
    points: '路線上的點',
    count: plural('{count} 個點'),
    point: '點 {number}',
    remove: '刪除點 {number}',
    edit: '在地圖上編輯',
    editBanner: '在地圖上編輯路線 {name}',
    editTip:
      '拖曳一個點即可移動它。點擊一段線可在其中插入一個點，點擊空地可在末端新增一個點。Alt + 點擊可刪除一個點。每次修改都可以一步復原。',
    reverse: '反轉方向',
    reverseTip:
      '最後一個點變為第一個點。從終點出發沿路線派出隊伍的規則，會讓隊伍走與之前相同的路，但方向相反。',
    offMapWarning: '這條路線有一個點在地圖之外。請輸入它的位置，或在地圖上移動它。',
  },
  usedBy: '使用它的規則',
  unused: {
    point: '沒有規則使用這個點。',
    area: '沒有規則使用這個區域。',
    square: '沒有規則使用這個方形區域。',
    route: '沒有規則使用這條路線。',
  },
  computer: '電腦計畫也使用它：{seats}。',
  deleting: {
    titles: {
      point: '刪除點 {name}？',
      area: '刪除區域 {name}？',
      square: '刪除方形區域 {name}？',
      route: '刪除路線 {name}？',
    },
    confirms: { point: '刪除點', area: '刪除區域', square: '刪除方形區域', route: '刪除路線' },
    deleted: {
      point: '已刪除點 {name}。',
      area: '已刪除區域 {name}。',
      square: '已刪除方形區域 {name}。',
      route: '已刪除路線 {name}。',
    },
    lines: plural('規則中有 {count} 行使用它。'),
    computer: '電腦計畫（{seats}）將失去這個地點：相應欄位會留空。',
  },
} as const satisfies EditorMessages['rules']['places'];
