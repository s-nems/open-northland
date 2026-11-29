import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const groups = {
  intro: {
    title: '群组',
    text: '群组是规则所涉及的一批有名称的人、建筑、载具或动物：规则派遣群组、清点群组，或检查其中是否还有人活着。从列表中选择一个群组，或新建一个。',
  },
  sections: {
    people: { title: '人员', none: '地图上还没有人员群组。' },
    buildings: { title: '建筑', none: '地图上还没有建筑群组。' },
    vehicles: { title: '载具', none: '地图上还没有载具群组。' },
    animals: { title: '动物', none: '地图上还没有动物群组。' },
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
  name: '群组名称',
  unnamed: '未命名的群组',
  emptyAtStart: '开局时为空，由规则填充',
  empty: '开局时为空',
  about: '名称只有作者能看到：规则语句用它来称呼这个群组。',
  leads: {
    people:
      '群组包括你在这里指定的、放置在地图上的人，以及带有“群组”字段的规则创建的人。规则派遣他们、清点他们，或检查他们是否还活着。',
    buildings:
      '群组包括你在这里指定的、放置在地图上的建筑，以及带有“群组”字段的规则建造的建筑。规则清点它们、为其补充物资，或检查它们是否还在。',
    vehicles:
      '群组包括你在这里指定的、放置在地图上的载具，以及带有“群组”字段的规则创建的载具。规则派遣它们，或检查它们是否还在。',
    animals:
      '群组包括你在这里指定的、放置在地图上的动物，以及带有“群组”字段的规则创建的动物。规则清点它们，或检查它们是否还活着。',
  },
  members: {
    people: anyCount('地图上：{count} 人。'),
    buildings: anyCount('地图上：{count} 座建筑。'),
    vehicles: anyCount('地图上：{count} 辆载具。'),
    animals: anyCount('地图上：{count} 只动物。'),
  },
  nobody: {
    people: '地图上没有人属于这个群组。',
    buildings: '地图上没有建筑属于这个群组。',
    vehicles: '地图上没有载具属于这个群组。',
    animals: '地图上没有动物属于这个群组。',
  },
  filled: '由规则填充。',
  pickNote: {
    people: '在地图上逐个点击应属于群组的人；点击群组中的人会将其移出。按 Esc 结束。',
    buildings: '在地图上逐个点击应属于群组的建筑；点击群组中的建筑会将其移出。按 Esc 结束。',
    vehicles: '在地图上逐个点击应属于群组的载具；点击群组中的载具会将其移出。按 Esc 结束。',
    animals: '在地图上逐个点击应属于群组的动物；点击群组中的动物会将其移出。按 Esc 结束。',
  },
  emptyGroup: '清空群组',
  emptied: '群组 {group}在地图上已没有成员。',
  sharedNumber: '群组 {other} 也使用编号 {number}：游戏无法区分它们。',
  usedBy: '使用它的规则',
  unused: '没有规则使用这个群组。',
  computer: '电脑计划也使用它：{seats}。',
  deleting: {
    title: '删除群组 {name}？',
    confirm: '删除群组',
    deleted: '已删除群组 {name}。',
    lines: anyCount('规则中有 {count} 行使用它。'),
    members: anyCount('地图上的 {count} 个成员将不再属于任何群组。'),
    views: anyCount('{count} map views in the briefings show this group: they go with it.'),
    computer: '电脑计划（{seats}）将失去这个群组。',
  },
} as const satisfies EditorMessages['rules']['groups'];
