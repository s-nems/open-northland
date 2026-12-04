import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'AI',
  on: 'AI 智慧代理連線：已開啟',
  off: 'AI 智慧代理連線：已關閉',
  failed: 'AI 智慧代理連線：未能啟動',
  title: 'AI 智慧代理連線',
  allows: '這台電腦上的 AI 智慧代理可以讀取並修改編輯器中開啟的地圖。它的每次修改都是一步普通的復原。',
  offHint: '開啟後即可連接 Claude Code、Codex CLI 或 Cursor 等智慧代理。',
  address: '智慧代理連線位址',
  moved: '連接埠 {port} 已被占用，因此位址已變更。先前設定的用戶端需要使用新位址。',
  portsTaken:
    '連線未能啟動：連接埠 {port} 及其後的連接埠都被其他程式占用。請關閉其中一個程式，然後重新開啟連線。',
  notStarted: '連線未能啟動。請重新開啟，或重新啟動遊戲。',
  claudeCode: 'Claude Code：在終端機中執行此指令。',
  codex: 'Codex CLI：將此內容加入 ~/.codex/config.toml。',
  cursor: 'Cursor：將此項目加入 ~/.cursor/mcp.json。',
  claudeDesktop: 'Claude Desktop 暫時還無法連線到此版本。',
  copy: '複製',
  copied: '已複製',
  copyFailed: '複製失敗。請選取文字後手動複製。',
  web: 'AI 智慧代理連線僅適用於遊戲的桌面版。請安裝桌面版以使用 AI。',
  download: '下載桌面版',
} as const satisfies EditorMessages['agent'];
