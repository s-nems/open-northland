import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const places = {
  intro: {
    title: '地点',
    text: '点、区域、方形区域和路线是地图上有名称的地点，供规则引用。从列表中选择一个，或新建一个：先在地图上指定它，再为它命名。',
  },
  sections: {
    point: { title: '点', none: '地图还没有点。' },
    area: { title: '区域', none: '地图还没有区域。' },
    square: { title: '方形区域', none: '地图还没有方形区域。' },
    route: { title: '路线', none: '地图还没有路线。' },
  },
  addTips: {
    point: '在地图上点击点的位置，然后为它命名。',
    area: '在地图上点击区域的中心并拖动以设置范围，然后为它命名。',
    square: '在地图上点击方形区域的中心并拖动以设置半边长，然后为它命名。',
    route: '在地图上依次点击路线的各个点。按 Enter 结束绘制，然后为它命名。',
  },
  addMenu: {
    point: {
      name: '点',
      hint: '一个节点：规则在那里放置东西、把人派往那里，或把视角移到那里。',
    },
    area: {
      name: '区域',
      hint: '围绕中心的圆形：规则检查谁站在其中，或揭开它。',
    },
    square: {
      name: '方形区域',
      hint: '围绕中心的正方形：规则改变其中的天气。',
    },
    route: {
      name: '路线',
      hint: '按顺序经过各点的折线：规则让一组人或载具沿它行进，电脑的巡逻队沿它循环巡逻。',
    },
  },
  unnamed: { point: '未命名的点', area: '未命名的区域', square: '未命名的方形区域', route: '未命名的路线' },
  usedIn: { one: '用于规则 {rule}', more: '用于规则 {rule} 等' },
  names: { point: '点的名称', area: '区域的名称', square: '方形区域的名称', route: '路线的名称' },
  offMap: '{where}，在地图之外',
  about: '名称只有作者能看到：规则语句用它来称呼这个地点。',
  leads: {
    point: '点是地图上的一个节点。规则在这里放置人、建筑或箱子，把人派到这里，或把玩家的视角移到这里。',
    area: '区域由中心和范围构成：离中心不超过范围的每一格都在其中，边缘也算。规则检查谁站在其中，或为玩家探明它。',
    square: '方形区域由中心和半边长构成：半边长是从中心向每个方向延伸的节点数。规则在其中改变天气。',
    route:
      '路线是按顺序经过各点的折线。规则派一个群组沿它行进：每个人从一个点走到下一个点，点与点之间怎么走由游戏决定。电脑的巡逻队沿它一圈又一圈地巡逻。',
  },
  offMapWarning: '这个地点在地图之外，所以规则在其中找不到任何东西。请输入位置，或在地图上重新指定它。',
  sizes: { area: '范围', square: '半边长' },
  sizeTip: '从 0 开始。规则所及的格不超过这个大小；电脑计划的条件和地面着色所及的范围略小一些。',
  wholeMap: '整张地图',
  wholeMapValue: '整张地图',
  wholeMapTip: '无论中心在哪里，这个位置都覆盖地图上的每一格。关闭后，它会恢复原来的大小。',
  centreOnly:
    '范围为 0 时，在规则中只包括中心那一格，在电脑计划的条件中则什么也不包括。注意：对这样的区域使用“揭开区域”会揭开整张地图。',
  repick: '在地图上重新指定',
  seatNodes: {
    title: '各玩家的地点',
    asPlace: '与地点本身相同',
    at: '{x}, {y}',
    pick: '在地图上指定',
    clear: '与地点相同',
    banner: '在地图上指定{seat}的地点',
    tip: '点击该玩家的地点所在位置。其他玩家的地点保持不变。',
  },
  repickBanners: {
    point: '在地图上指定点 {name} 的新位置',
    area: '在地图上指定区域 {name} 的新中心',
    square: '在地图上指定方形区域 {name} 的新中心',
  },
  repickTips: {
    point: '点击新位置。使用这个点的规则会随之更新。',
    area: '点击新中心，或从中心拖动以同时设置范围。使用这个区域的规则会随之更新。',
    square: '点击新中心，或从中心拖动以同时设置半边长。使用这个方形区域的规则会随之更新。',
  },
  follows: {
    label: '跟随群组',
    none: '固定不动',
    on: '该地点始终位于此群组中在地图上停留最久的成员所在之处。群组无人在地图上时，效果不起作用，条件不成立。',
    off: '选择一个群组，让地点随它移动。',
    taken: '有规则移动此地点，或电脑计划使用它，因此它不能跟随群组。',
  },
  route: {
    points: '路线上的点',
    count: plural('{count} 个点'),
    point: '点 {number}',
    remove: '删除点 {number}',
    edit: '在地图上编辑',
    editBanner: '在地图上编辑路线 {name}',
    editTip:
      '拖动一个点即可移动它。点击一段线可在其中插入一个点，点击空地可在末尾添加一个点。Alt + 点击可删除一个点。每次修改都可以一步撤销。',
    reverse: '反转方向',
    reverseTip:
      '最后一个点变为第一个点。从终点出发沿路线派出队伍的规则，会让队伍走与之前相同的路，但方向相反。',
    offMapWarning: '这条路线有一个点在地图之外。请输入它的位置，或在地图上移动它。',
  },
  usedBy: '使用它的规则',
  unused: {
    point: '没有规则使用这个点。',
    area: '没有规则使用这个区域。',
    square: '没有规则使用这个方形区域。',
    route: '没有规则使用这条路线。',
  },
  computer: '电脑计划也使用它：{seats}。',
  deleting: {
    titles: {
      point: '删除点 {name}？',
      area: '删除区域 {name}？',
      square: '删除方形区域 {name}？',
      route: '删除路线 {name}？',
    },
    confirms: { point: '删除点', area: '删除区域', square: '删除方形区域', route: '删除路线' },
    deleted: {
      point: '已删除点 {name}。',
      area: '已删除区域 {name}。',
      square: '已删除方形区域 {name}。',
      route: '已删除路线 {name}。',
    },
    lines: plural('规则中有 {count} 行使用它。'),
    computer: '电脑计划（{seats}）将失去这个地点：相应字段会留空。',
  },
} as const satisfies EditorMessages['rules']['places'];
