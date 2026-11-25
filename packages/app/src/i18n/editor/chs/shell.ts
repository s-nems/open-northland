import type { EditorMessages } from '../eng/index.js';

export const shell = {
  title: '地图编辑器',
  underConstruction: '编辑器仍在制作中，目前还不能在这里修改地图。',
  firstScreen: '这里将显示第一个界面：空白地图，或游戏中地图的副本。',
  mapNamed: '地址指向地图“{map}”。编辑器还不能打开地图。',
  stages: '工作阶段：{stages}',
} as const satisfies EditorMessages['shell'];
