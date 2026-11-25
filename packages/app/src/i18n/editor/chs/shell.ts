import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: '地图编辑器',
  underConstruction: '编辑器仍在制作中，目前还不能在这里修改地图。',
  firstScreen: '这里将显示第一个界面：空白地图，或游戏中地图的副本。',
  mapUnavailable: '无法打开地图“{map}”。',
  mapUnavailableReason: '地图不存在或已损坏。',
  stages: '工作阶段：{stages}',
  position: '位置：{x}, {y}（格）',
  positionOffMap: '位置：地图外',
  positionNone: '位置：-',
  positionTip: '光标所在的位置，以格计，与规则中的计法相同。一个地块等于两格。',
  loadingTip: '按住鼠标中键，或按住空格键和鼠标左键，即可移动地图。滚轮会以光标所在处为中心缩放。',
} as const satisfies EditorMessages['shell'];
