import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: '开始游戏',
  tip: '保存地图并在其上开始一局普通游戏（F5）',
  refused: {
    title: '这张地图还不能玩',
    count: {
      one: '游戏不会载入这张地图：{count} 个问题。',
      few: '游戏不会载入这张地图：{count} 个问题。',
      many: '游戏不会载入这张地图：{count} 个问题。',
    },
    more: {
      one: '还有 {count} 个问题。',
      few: '还有 {count} 个问题。',
      many: '还有 {count} 个问题。',
    },
    note: '提醒和缺少的地图简介不会妨碍游戏。',
    cancel: '取消',
    openCheck: '打开检查',
  },
  returned: '地图与开局前保存的一样。撤销记录重新开始。',
  start: {
    title: '在这张地图上游戏',
    body: '编辑器会保存地图并打开普通的游戏开局：像在任何地图上一样选择玩家和对局设置。这就是游戏本身，没有测试模式。',
    copy: '这份副本会以“{name}”进入“我的地图”。游戏的地图保持不变。',
    human: '在这个剧本中你扮演“{name}”（玩家 {seat}，大厅中为玩家 {lobby}）。',
    back: '返回方法：在游戏中按 Esc，并在游戏菜单中选择“返回编辑器”。编辑器会在同一个阶段打开。',
    cancel: '取消',
    confirm: '保存并开始游戏',
  },
} as const satisfies EditorMessages['shell']['play'];
