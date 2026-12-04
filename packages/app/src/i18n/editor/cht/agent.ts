import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'AI',
  on: 'AI 智慧代理連線：已開啟',
  off: 'AI 智慧代理連線：已關閉',
  failed: 'AI 智慧代理連線：未能啟動',
  starting: 'AI 智慧代理連線：正在啟動',
  startingSummary: '正在啟動。智慧代理稍後即可連線。',
  title: 'AI 智慧代理連線',
  offSummary:
    '已關閉。開啟後，只要這個編輯器開著，本機上的 AI 智慧代理就能讀取並修改開啟的地圖。它的每次修改都能像你自己的一樣復原。',
  onSummary: '已開啟：只要這個編輯器開著，智慧代理就能連線。',
  moved: '連接埠 {port} 已被占用，因此位址已變更。先前設定的用戶端需要使用新位址。',
  portsTaken:
    '連線未能啟動：連接埠 {port} 及其後的連接埠都被其他程式占用。請關閉其中一個程式，然後重新開啟連線。',
  notStarted: '連線未能啟動。請重新開啟，或重新啟動遊戲。',
  address: '伺服器位址',
  pages: { connect: '連線', activity: '動態' },
  clientsLabel: '用戶端',
  kinds: { app: '應用程式', editor: '程式碼編輯器', terminal: '終端機', other: '其他' },
  otherClient: '其他用戶端',
  clients: {
    claudeDesktop: {
      save: '儲存擴充功能。它會自己找到編輯器，所以位址變了也不用重新儲存。',
      settings: '在 Claude Desktop 中開啟設定「Settings」（Mac 上按 Cmd+,，Windows 上按 Ctrl+,）。',
      desktopApp: '選擇左側清單底部的「Desktop app」。',
      manage: '點選「Extensions」旁邊的「Manage」。',
      drop: '把儲存的檔案拖到該頁面，或選擇「Advanced settings」>「Install Extension…」，然後選取該檔案。',
      confirm: '點選「Install」確認。在新對話中，只要編輯器開著並且連線已開啟，Claude 就能看到編輯器的工具。',
      warning: '不要用「Plugins」，也不要拖進對話視窗：那裡只會把檔案當成附件或拒絕它，不會安裝任何東西。',
      alternative: '也可以在 Finder 或檔案總管中按兩下儲存的檔案。',
    },
    chatgpt: {
      open: '在 ChatGPT 桌面應用程式中開啟 Settings > MCP servers，選擇 Add server。',
      add: '輸入名稱 northland-editor，選擇 Streamable HTTP，然後貼上位址：',
      save: '選擇 Save，然後選擇 Restart。',
      note: '瀏覽器中的 ChatGPT 無法連線本機上的伺服器。ChatGPT 應用程式、Codex CLI 和 Codex 擴充功能共用這項設定。',
    },
    cursor: {
      open: '開啟主資料夾中的 ~/.cursor/mcp.json；如果只想在某個專案中使用，就開啟該專案中的 .cursor/mcp.json。',
      paste: '在其中新增伺服器：',
      enable: '在 Cursor 的 MCP 設定中確認伺服器已開啟。',
    },
    vscode: {
      open: 'GitHub Copilot 從 ~/.copilot/mcp-config.json 讀取伺服器。開啟這個檔案，或在命令面板中執行 MCP: Add Server 並選擇 Copilot Global。',
      paste: '在其中新增伺服器：',
      agent: 'Copilot 在聊天的 Agent 模式中使用編輯器的工具。',
    },
    windsurf: {
      open: '在 Windsurf 的 Cascade 面板中開啟 MCP 選單，選擇 Open MCP config file。',
      paste: '在其中新增伺服器：',
      refresh: '儲存檔案，然後在 MCP 設定中按重新整理按鈕。',
    },
    jetbrains: {
      open: '開啟 Settings | Tools | AI Assistant | Model Context Protocol (MCP)，點選 Add。',
      paste: '選擇 JSON 並貼上：',
      apply: '點選 OK，然後點選 Apply。',
      note: '這適用於 IntelliJ IDEA、PyCharm、WebStorm 等 JetBrains IDE 中的 AI Assistant。',
    },
    cline: {
      open: '在 Cline 面板中點選 MCP Servers，開啟 Configure 標籤頁，選擇 Configure MCP Servers。',
      paste: '在檔案中新增伺服器：',
      note: '保留 "type": "streamableHttp"。沒有它，Cline 會使用舊的 SSE 傳輸方式，無法連線。',
    },
    trae: {
      open: '在 Trae 中開啟 Settings > MCP，選擇 Add > Create Manually。',
      paste: '貼上這個項目：',
      confirm: '點選 Confirm。',
    },
    claudeCode: {
      run: '在終端機中執行：',
      check: '在 Claude Code 中輸入 /mcp 查看是否已連線。',
    },
    codex: {
      paste: '將以下內容加入 ~/.codex/config.toml：',
      check: '在 Codex 中輸入 /mcp 查看已連線的伺服器。',
      note: 'ChatGPT 桌面應用程式和 Codex 擴充功能讀取同一個檔案。',
    },
    gemini: {
      run: '在終端機中執行：',
      check: '在 Gemini CLI 中輸入 /mcp 查看是否已連線。',
    },
    qwen: {
      run: '在終端機中、你使用 Qwen Code 的資料夾裡執行：',
      check: '開始一個新工作階段，編輯器的工具就會出現。',
    },
    opencode: {
      run: '在終端機中執行：',
      check: '開始一個新工作階段，編輯器的工具就會出現。',
    },
    other: {
      address: '任何支援 Streamable HTTP 的 MCP 用戶端都可以用這個位址連線，無需登入：',
      json: '許多用戶端的 JSON 設定都接受這樣的項目：',
      note: '位址的鍵名可能是 url、serverUrl 或 httpUrl，請查看用戶端的文件。只能透過 stdio 執行伺服器的用戶端以及瀏覽器中的網頁都無法連線。',
    },
    chat: {
      ask: '好了。現在只要在聊天視窗裡用自己的話說出你想對編輯器中開啟的地圖做什麼。例如：',
      examples: [
        '跟我說說這張地圖上發生了什麼。',
        '新增一個目標：收集 20 木材，獎勵 3 名搬運工。',
        '檢查一下這張地圖有沒有錯誤。',
      ],
      ready:
        '遊戲需要在執行中，編輯器中開著地圖，並且連線已開啟。每項修改都可以復原：按 Ctrl+Z，或在「動態」頁點選「復原智慧代理的修改」。',
    },
    thenAsk: '然後向智慧代理詢問編輯器中開啟的地圖。',
  },
  saveExtension: '儲存 Claude Desktop 擴充功能',
  extensionSaved: '已儲存 {name}。',
  extensionFailed: '無法儲存擴充功能。',
  showInFolder: '在資料夾中顯示',
  copy: '複製',
  copied: '已複製',
  copyFailed: '複製失敗。請選取文字後手動複製。',
  web: 'AI 智慧代理連線僅適用於遊戲的桌面版。請安裝桌面版以使用 AI。',
  download: '下載桌面版',
  activity: {
    working: '智慧代理正在工作…',
    log: '智慧代理呼叫紀錄',
    empty:
      '智慧代理的呼叫會顯示在這裡：它讀取了什麼，以及每次修改和它的說明。每次修改都是普通的一步，可以像你自己的一樣復原。',
    kinds: {
      read: '讀取',
      change: '修改',
      unchanged: '無變更',
      refused: '已拒絕',
      failed: '錯誤',
      check: '檢查',
    },
    reads: { one: '{count} 次讀取', few: '{count} 次讀取', many: '{count} 次讀取' },
    changed: {
      one: '智慧代理以 {count} 步修改了地圖。',
      few: '智慧代理以 {count} 步修改了地圖。',
      many: '智慧代理以 {count} 步修改了地圖。',
    },
    rollBack: '復原智慧代理的修改',
    rollback: {
      title: '復原智慧代理的修改？',
      undoes: {
        one: '將復原智慧代理第一次修改以來的 {count} 步。',
        few: '將復原智慧代理第一次修改以來的 {count} 步。',
        many: '將復原智慧代理第一次修改以來的 {count} 步。',
      },
      yours: {
        one: '其中 {count} 步是你的：復原紀錄只有一條線，因此無法保留你在其間所做的步驟。',
        few: '其中 {count} 步是你的：復原紀錄只有一條線，因此無法保留你在其間所做的步驟。',
        many: '其中 {count} 步是你的：復原紀錄只有一條線，因此無法保留你在其間所做的步驟。',
      },
      since: '智慧代理的修改從它在開啟連線、開啟地圖或上次復原它的修改之後的第一次修改算起。',
      restoreHint: '在你做出新的修改之前，可以用提示中的「還原」找回這些步驟。',
      cancel: '取消',
      confirm: '復原修改',
      done: {
        one: '已復原 {count} 步，地圖回到了智慧代理修改之前的狀態。',
        few: '已復原 {count} 步，地圖回到了智慧代理修改之前的狀態。',
        many: '已復原 {count} 步，地圖回到了智慧代理修改之前的狀態。',
      },
      restore: '還原',
      restored: { one: '已還原 {count} 步。', few: '已還原 {count} 步。', many: '已還原 {count} 步。' },
      restoreGone: '這些步驟已無法還原：地圖在復原後又有了變更。',
    },
  },
} as const satisfies EditorMessages['agent'];
