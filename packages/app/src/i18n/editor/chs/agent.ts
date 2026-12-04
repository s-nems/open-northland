import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'AI',
  on: 'AI 智能体连接：已开启',
  off: 'AI 智能体连接：已关闭',
  failed: 'AI 智能体连接：未能启动',
  title: 'AI 智能体连接',
  allows: '本机上的 AI 智能体可以读取并修改编辑器中打开的地图。它的每次修改都是一步普通的撤销。',
  offHint: '开启后即可连接 Claude Code、Codex CLI 或 Cursor 等智能体。',
  address: '智能体连接地址',
  moved: '端口 {port} 已被占用，因此地址已更改。之前设置的客户端需要使用新地址。',
  portsTaken:
    '连接未能启动：端口 {port} 及其后的端口都被其他程序占用。请关闭其中一个程序，然后重新开启连接。',
  notStarted: '连接未能启动。请重新开启，或重新启动游戏。',
  claudeCode: 'Claude Code：在终端中运行此命令。',
  codex: 'Codex CLI：将此内容添加到 ~/.codex/config.toml。',
  cursor: 'Cursor：将此条目添加到 ~/.cursor/mcp.json。',
  claudeDesktop: 'Claude Desktop 暂时还无法连接此版本。',
  copy: '复制',
  copied: '已复制',
  copyFailed: '复制失败。请选中文本后手动复制。',
  web: 'AI 智能体连接仅适用于游戏的桌面版。请安装桌面版以使用 AI。',
  download: '下载桌面版',
} as const satisfies EditorMessages['agent'];
