import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'AI',
  on: 'AI 智能体连接：已开启',
  off: 'AI 智能体连接：已关闭',
  failed: 'AI 智能体连接：未能启动',
  starting: 'AI 智能体连接：正在启动',
  startingSummary: '正在启动。智能体稍后即可连接。',
  title: 'AI 智能体连接',
  offSummary:
    '已关闭。开启后，只要这个编辑器开着，本机上的 AI 智能体就能读取并修改打开的地图。它的每次修改都能像你自己的一样撤销。',
  onSummary: '已开启：只要这个编辑器开着，智能体就能连接。',
  moved: '端口 {port} 已被占用，因此地址已更改。之前设置的客户端需要使用新地址。',
  portsTaken:
    '连接未能启动：端口 {port} 及其后的端口都被其他程序占用。请关闭其中一个程序，然后重新开启连接。',
  notStarted: '连接未能启动。请重新开启，或重新启动游戏。',
  address: '服务器地址',
  pages: { connect: '连接', activity: '动态' },
  clientsLabel: '客户端',
  kinds: { app: '应用', editor: '代码编辑器', terminal: '终端', other: '其他' },
  otherClient: '其他客户端',
  clients: {
    claudeDesktop: {
      save: '保存扩展。它会自己找到编辑器，所以地址变了也不用重新保存。',
      settings: '在 Claude Desktop 中打开设置“Settings”（Mac 上按 Cmd+,，Windows 上按 Ctrl+,）。',
      desktopApp: '选择左侧列表底部的“Desktop app”。',
      manage: '点击“Extensions”旁边的“Manage”。',
      drop: '把保存的文件拖到该页面，或选择“Advanced settings”>“Install Extension…”，然后选中该文件。',
      confirm: '点击“Install”确认。在新对话中，只要编辑器开着并且连接已开启，Claude 就能看到编辑器的工具。',
      warning: '不要用“Plugins”，也不要拖进对话窗口：那里只会把文件作为附件或拒绝它，不会安装任何东西。',
      alternative: '也可以在访达或资源管理器中双击保存的文件。',
    },
    chatgpt: {
      open: '在 ChatGPT 桌面应用中打开 Settings > MCP servers，选择 Add server。',
      add: '输入名称 northland-editor，选择 Streamable HTTP，然后粘贴地址：',
      save: '选择 Save，然后选择 Restart。',
      note: '浏览器中的 ChatGPT 无法连接本机上的服务器。ChatGPT 应用、Codex CLI 和 Codex 扩展共用这项设置。',
    },
    cursor: {
      open: '打开主文件夹中的 ~/.cursor/mcp.json；如果只想在某个项目中使用，就打开该项目中的 .cursor/mcp.json。',
      paste: '在其中添加服务器：',
      enable: '在 Cursor 的 MCP 设置中确认服务器已开启。',
    },
    vscode: {
      open: 'GitHub Copilot 从 ~/.copilot/mcp-config.json 读取服务器。打开这个文件，或在命令面板中运行 MCP: Add Server 并选择 Copilot Global。',
      paste: '在其中添加服务器：',
      agent: 'Copilot 在聊天的 Agent 模式中使用编辑器的工具。',
    },
    windsurf: {
      open: '在 Windsurf 的 Cascade 面板中打开 MCP 菜单，选择 Open MCP config file。',
      paste: '在其中添加服务器：',
      refresh: '保存文件，然后在 MCP 设置中按刷新按钮。',
    },
    jetbrains: {
      open: '打开 Settings | Tools | AI Assistant | Model Context Protocol (MCP)，点击 Add。',
      paste: '选择 JSON 并粘贴：',
      apply: '点击 OK，然后点击 Apply。',
      note: '这适用于 IntelliJ IDEA、PyCharm、WebStorm 等 JetBrains IDE 中的 AI Assistant。',
    },
    cline: {
      open: '在 Cline 面板中点击 MCP Servers，打开 Configure 标签页，选择 Configure MCP Servers。',
      paste: '在文件中添加服务器：',
      note: '保留 "type": "streamableHttp"。没有它，Cline 会使用旧的 SSE 传输方式，无法连接。',
    },
    trae: {
      open: '在 Trae 中打开 Settings > MCP，选择 Add > Create Manually。',
      paste: '粘贴这条配置：',
      confirm: '点击 Confirm。',
    },
    claudeCode: {
      run: '在终端中运行：',
      check: '在 Claude Code 中输入 /mcp 查看是否已连接。',
    },
    codex: {
      paste: '将以下内容添加到 ~/.codex/config.toml：',
      check: '在 Codex 中输入 /mcp 查看已连接的服务器。',
      note: 'ChatGPT 桌面应用和 Codex 扩展读取同一个文件。',
    },
    gemini: {
      run: '在终端中运行：',
      check: '在 Gemini CLI 中输入 /mcp 查看是否已连接。',
    },
    qwen: {
      run: '在终端中、你使用 Qwen Code 的文件夹里运行：',
      check: '开始一个新会话，编辑器的工具就会出现。',
    },
    opencode: {
      run: '在终端中运行：',
      check: '开始一个新会话，编辑器的工具就会出现。',
    },
    other: {
      address: '任何支持 Streamable HTTP 的 MCP 客户端都可以用这个地址连接，无需登录：',
      json: '许多客户端的 JSON 设置都接受这样的配置：',
      note: '地址的键名可能是 url、serverUrl 或 httpUrl，请查看客户端的文档。只能通过 stdio 运行服务器的客户端以及浏览器中的网页都无法连接。',
    },
    chat: {
      ask: '好了。现在只需在聊天窗口里用自己的话说出你想对编辑器中打开的地图做什么。例如：',
      examples: [
        '跟我说说这张地图上发生了什么。',
        '添加一个目标：收集 20 木材，奖励 3 名搬运工。',
        '检查一下这张地图有没有错误。',
      ],
      ready:
        '游戏需要在运行，编辑器中打开着地图，并且连接已开启。每处修改都可以撤销：按 Ctrl+Z，或在“动态”页点击“撤销智能体的修改”。',
    },
    thenAsk: '然后向智能体询问编辑器中打开的地图。',
  },
  saveExtension: '保存 Claude Desktop 扩展',
  extensionSaved: '已保存 {name}。',
  extensionFailed: '无法保存扩展。',
  showInFolder: '在文件夹中显示',
  copy: '复制',
  copied: '已复制',
  copyFailed: '复制失败。请选中文本后手动复制。',
  web: 'AI 智能体连接仅适用于游戏的桌面版。请安装桌面版以使用 AI。',
  download: '下载桌面版',
  activity: {
    working: '智能体正在工作…',
    log: '智能体调用记录',
    empty:
      '智能体的调用会显示在这里：它读取了什么，以及每次修改和它的说明。每次修改都是普通的一步，可以像你自己的一样撤销。',
    kinds: {
      read: '读取',
      change: '修改',
      unchanged: '无变化',
      refused: '已拒绝',
      failed: '出错',
      check: '检查',
    },
    reads: { one: '{count} 次读取', few: '{count} 次读取', many: '{count} 次读取' },
    changed: {
      one: '智能体用 {count} 步修改了地图。',
      few: '智能体用 {count} 步修改了地图。',
      many: '智能体用 {count} 步修改了地图。',
    },
    rollBack: '撤销智能体的修改',
    rollback: {
      title: '撤销智能体的修改？',
      undoes: {
        one: '将撤销智能体第一次修改以来的 {count} 步。',
        few: '将撤销智能体第一次修改以来的 {count} 步。',
        many: '将撤销智能体第一次修改以来的 {count} 步。',
      },
      yours: {
        one: '其中 {count} 步是你的：撤销历史只有一条线，因此无法保留你在其间所做的步骤。',
        few: '其中 {count} 步是你的：撤销历史只有一条线，因此无法保留你在其间所做的步骤。',
        many: '其中 {count} 步是你的：撤销历史只有一条线，因此无法保留你在其间所做的步骤。',
      },
      since: '智能体的修改从它在开启连接、打开地图或上次撤销它的修改之后的第一次修改算起。',
      restoreHint: '在你做出新的修改之前，可以用提示中的“恢复”找回这些步骤。',
      cancel: '取消',
      confirm: '撤销修改',
      done: {
        one: '已撤销 {count} 步，地图回到了智能体修改之前的状态。',
        few: '已撤销 {count} 步，地图回到了智能体修改之前的状态。',
        many: '已撤销 {count} 步，地图回到了智能体修改之前的状态。',
      },
      restore: '恢复',
      restored: { one: '已恢复 {count} 步。', few: '已恢复 {count} 步。', many: '已恢复 {count} 步。' },
      restoreGone: '这些步骤已无法恢复：地图在撤销后又有了改动。',
    },
  },
} as const satisfies EditorMessages['agent'];
