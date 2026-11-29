import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: '开始游戏',
  tip: 'Checks the map, saves it once you confirm and starts an ordinary game on it (F5)',
  refused: {
    title: '这张地图还不能玩',
    count: {
      one: '游戏无法载入这张地图：有 {count} 个问题。',
      few: '游戏无法载入这张地图：有 {count} 个问题。',
      many: '游戏无法载入这张地图：有 {count} 个问题。',
    },
    more: {
      one: '还有 {count} 个问题。',
      few: '还有 {count} 个问题。',
      many: '还有 {count} 个问题。',
    },
    note: '提醒和缺少的地图简介不会妨碍游戏。',
    cancel: '取消',
    openCheck: '打开“检查”',
  },
  returned: '地图与开始游戏前保存时一样。撤销记录从头开始。',
  start: {
    title: '在这张地图上开始游戏',
    body: '编辑器会保存地图，并打开普通的游戏开局界面：像在任何地图上一样选择玩家和对局设置。这就是正式游戏，没有测试模式。',
    copy: '这份副本会以“{name}”为名进入“我的地图”。游戏中的原地图保持不变。',
    human: '在这个剧本中，你将扮演“{name}”（玩家 {seat}，在大厅中是玩家 {lobby}）。',
    back: '返回方法：在游戏中按 Esc，并在游戏菜单中选择“返回编辑器”。编辑器会在同一个阶段打开。',
    cancel: '取消',
    confirm: '保存并开始游戏',
  },
} as const satisfies EditorMessages['shell']['play'];
