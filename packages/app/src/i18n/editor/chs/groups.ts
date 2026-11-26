import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const groups = {
  intro: {
    title: '群组',
    text: '群组是规则所涉及的、有名称的一群人、建筑、载具或动物：规则让群组继续行进、清点它，或检查其中是否还有人活着。从列表中选择一个群组，或添加新的。',
  },
  sections: {
    people: { title: '人', label: '人的群组', none: '地图还没有人的群组。' },
    buildings: { title: '建筑', label: '建筑群组', none: '地图还没有建筑群组。' },
    vehicles: { title: '载具', label: '载具群组', none: '地图还没有载具群组。' },
    animals: { title: '动物', label: '动物群组', none: '地图还没有动物群组。' },
  },
  addTips: {
    people: '添加人的群组',
    buildings: '添加建筑群组',
    vehicles: '添加载具群组',
    animals: '添加动物群组',
  },
  name: '群组名称',
  unnamed: '未命名的群组',
  emptyAtStart: '开局时为空，由规则填充',
  empty: '开局时为空',
  about: '名称只有作者能看到：规则的句子用它称呼这个群组。',
  leads: {
    people:
      '群组包括你在这里指定的、地图上放置的人，以及带有“群组”字段的规则创建的人。规则让他们继续行进、清点他们，或检查他们是否活着。',
    buildings:
      '群组包括你在这里指定的、地图上放置的建筑，以及带有“群组”字段的规则建造的建筑。规则清点它们、向其中添加货物，或检查它们是否还在。',
    vehicles:
      '群组包括你在这里指定的、地图上放置的载具，以及带有“群组”字段的规则创建的载具。规则让它们继续行进，或检查它们是否还在。',
    animals:
      '群组包括你在这里指定的、地图上放置的动物，以及带有“群组”字段的规则创建的动物。规则清点它们，或检查它们是否活着。',
  },
  members: {
    people: anyCount('地图上：{count} 人。'),
    buildings: anyCount('地图上：{count} 座建筑。'),
    vehicles: anyCount('地图上：{count} 辆载具。'),
    animals: anyCount('地图上：{count} 只动物。'),
  },
  nobody: {
    people: '地图上没有任何成员属于这个群组。',
    buildings: '地图上没有任何成员属于这个群组。',
    vehicles: '地图上没有任何成员属于这个群组。',
    animals: '地图上没有任何成员属于这个群组。',
  },
  filled: '由规则填充。',
  pickNote: {
    people: '在地图上点击应属于群组的对象；点击群组中的成员会将其移出。按 Esc 结束。',
    buildings: '在地图上点击应属于群组的对象；点击群组中的成员会将其移出。按 Esc 结束。',
    vehicles: '在地图上点击应属于群组的对象；点击群组中的成员会将其移出。按 Esc 结束。',
    animals: '在地图上点击应属于群组的对象；点击群组中的成员会将其移出。按 Esc 结束。',
  },
  emptyGroup: '移出群组中的所有成员',
  emptied: '群组 {group} 在地图上已没有成员。',
  sharedNumber: '群组 {other} 也使用编号 {number}：游戏无法区分它们。',
  advanced: '高级',
  number:
    '游戏把这个群组称为编号 {number}。编号由编辑器或原始地图给出。规则和电脑的计划按名称指向群组，所以无需更改编号。',
  usedBy: '使用它的规则',
  unused: '没有规则使用这个群组。',
  computer: '电脑的计划也使用它：{seats}。',
  deleting: {
    title: '删除群组 {name}？',
    confirm: '删除群组',
    deleted: '已删除群组 {name}。',
    lines: anyCount('规则中有 {count} 行使用它。'),
    members: anyCount('地图上的 {count} 个成员将不再属于任何群组。'),
    computer: '电脑的计划（{seats}）会失去这个群组。',
  },
} as const satisfies EditorMessages['rules']['groups'];
