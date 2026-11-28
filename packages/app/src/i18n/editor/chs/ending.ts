import type { EditorMessages } from '../eng/index.js';

const anyCount = (text: string) => ({ one: text, few: text, many: text });

export const ending = {
  waiting: '等待玩家',
  unwritten: '未写入',
  byRules: '由地图规则决定',
  byLastStanding: '最后的幸存者获胜',
  more: '详情',
  less: '收起',
  noWin: '没有任何规则能带来胜利。游戏仍会载入这张地图。',
  detail: {
    lastStanding: '地图上最后一名玩家或最后一支队伍获胜。游戏会自行判定，所以编辑器不写入任何内容。',
    rivals: '以下玩家全部出局后，{human}获胜：{rivals}。',
    otherHumans: '只有{human}获胜。其他由真人控制的玩家也算作对手：{others}。',
    goodsRow: '最先收集到 {amount} × {good} 的玩家获胜。这是地图目标表中的一行，不是规则。',
    goodsRule: '{human}收集到 {amount} × {good} 时获胜。',
    peopleRow: '最先拥有 {people}的玩家获胜。这是地图目标表中的一行，不是规则。',
    peopleRule: '{human}拥有 {people}时获胜。',
    timeWon: '游戏进行 {time}后，{human}获胜。',
    timeLost: '游戏进行 {time}后，{human}失败，所有规则随之关闭。',
    ownRules: '结果由你的规则通过动作“获胜”和“失败”来决定。',
    written: '编辑器已把它作为普通规则写入文件夹{folder}。',
    edited:
      '文件夹{folder}中的规则与编辑器现在会为地图上的玩家写入的规则不同：你修改了它们，或者玩家有了变化。',
    editedRows: '编辑器写入目标表中结束游戏的那些行之后，你又修改了它们。',
    waits: '请先添加玩家：一名由真人控制的玩家和他的对手。他们出现在地图上后，编辑器会写入规则“{choice}”。',
    openPlayers: '打开“玩家”阶段',
    verdictRules:
      '这张地图的规则会宣布胜利或失败，所以游戏不会加入自己的“最后的幸存者”规则：由这些规则决定结局。',
    noVerdictRules:
      '没有规则宣布胜利或失败，目标表中也没有统计物资或人数的行，所以游戏用自己的“最后的幸存者”规则结束对局。',
    allies: '开局时与{human}友好的玩家不必出局：{allies}。',
    unwritten: '这种结束方式的规则没有写入：你撤销了编辑器的写入。',
    write: '写入规则',
  },
  inhabitants: anyCount('{count} 名居民'),
  soldiers: anyCount('{count} 名士兵'),
  fields: {
    amount: '数量',
    good: '物资',
    people: '人员',
    inhabitants: '居民',
    soldiers: '士兵',
    time: '多久之后',
    outcome: '届时该玩家',
    won: '获胜',
    lost: '失败',
  },
  ask: {
    title: '如何处理文件夹{folder}中的规则？',
    rowsTitle: '如何处理目标表中被修改的行？',
    text: '其中的规则与编辑器现在会为地图上的玩家写入的规则不同：你修改了它们，或者玩家有了变化。你可以把它们保留为自己的规则：它们会留下，并与新的结束方式一起继续生效；也可以把它们与之前的结束方式一起删除。撤销（Ctrl + Z）可以恢复一切。',
    keep: '保留为我的规则',
    remove: '删除这些规则',
    cancel: '取消',
  },
  removed: '文件夹{folder}已随之前的结束方式一起删除。',
  emptied: anyCount('其他规则中曾指定它的 {count} 行现在是空的。'),
  rowsRemoved: anyCount('目标表中删去了 {count} 行。'),
  pending: '地图上已经有玩家了，所以编辑器把结束规则写入了文件夹{folder}。',
  pendingAgain: '地图上的玩家有了变化，所以编辑器重新写入了结束规则。',
} as const satisfies EditorMessages['rules']['ending'];
