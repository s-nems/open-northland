import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const places = {
  intro: {
    title: '地点',
    text: '点、区域和方形区域是地图上有名称的地点，供规则指向。从列表中选择一个，或添加新的：先在地图上指定它，再为它命名。',
  },
  sections: {
    point: { title: '点', label: '地图的点', none: '地图还没有点。' },
    area: { title: '区域', label: '地图的区域', none: '地图还没有区域。' },
    square: { title: '方形区域', label: '地图的方形区域', none: '地图还没有方形区域。' },
  },
  addTips: {
    point: '在地图上点击点的位置，然后为它命名。',
    area: '在地图上点击区域的中心并拖动以设置范围，然后为它命名。',
    square: '在地图上点击方形区域的中心并拖动以设置半边长，然后为它命名。',
  },
  unnamed: { point: '未命名的点', area: '未命名的区域', square: '未命名的方形区域' },
  names: { point: '点的名称', area: '区域的名称', square: '方形区域的名称' },
  where: {
    point: 'x {x}，y {y}',
    area: 'x {x}，y {y}，范围 {range}',
    square: 'x {x}，y {y}，半边长 {half}',
  },
  offMap: '{where}，在地图之外',
  about: '名称只有作者能看到：规则的句子用它称呼这个地点。',
  leads: {
    point: '点是地图上的一个节点。规则在这里放置人、建筑或宝箱，把人派到这里，或把玩家的视野移到这里。',
    area: '区域是一个中心和一个范围：离中心不超过范围的每一格，包括边缘。规则检查谁站在其中，或揭开它。',
    square: '方形区域是一个中心和半边长：从中心向每个方向那么多个节点。规则在其中改变天气。',
  },
  offMapWarning: '这个地点在地图之外，所以规则在其中找不到任何东西。请输入位置，或在地图上重新指定它。',
  sizes: { area: '范围', square: '半边长' },
  repick: '在地图上重新指定',
  repickBanners: {
    point: '在地图上指定点 {name} 的新位置',
    area: '在地图上指定区域 {name} 的新中心',
    square: '在地图上指定方形区域 {name} 的新中心',
  },
  repickTips: {
    point: '点击新位置。使用这个点的规则会跟着它。',
    area: '点击新中心，或从它拖动以同时设置范围。使用这个区域的规则会跟着它。',
    square: '点击新中心，或从它拖动以同时设置半边长。使用这个方形区域的规则会跟着它。',
  },
  usedBy: '使用它的规则',
  unused: {
    point: '没有规则使用这个点。',
    area: '没有规则使用这个区域。',
    square: '没有规则使用这个方形区域。',
  },
  computer: '电脑的计划也使用它：{seats}。',
  deleting: {
    titles: {
      point: '删除点 {name}？',
      area: '删除区域 {name}？',
      square: '删除方形区域 {name}？',
    },
    confirms: { point: '删除点', area: '删除区域', square: '删除方形区域' },
    deleted: {
      point: '已删除点 {name}。',
      area: '已删除区域 {name}。',
      square: '已删除方形区域 {name}。',
    },
    lines: anyCount('规则中有 {count} 行使用它。'),
    computer: '电脑的计划（{seats}）会失去这个地点：它的字段会留空。',
  },
} as const satisfies EditorMessages['rules']['places'];
