/** The top bar's switch for an AI agent's connection, how to connect each client, and what the agent
 *  did. Client names, menu labels of a client's own interface, file paths and the snippets themselves
 *  stay untranslated. */
export const agent = {
  button: 'AI',
  on: 'AI agent connection: on',
  off: 'AI agent connection: off',
  failed: 'AI agent connection: did not start',
  starting: 'AI agent connection: starting',
  startingSummary: 'Starting. An agent can connect in a moment.',
  title: 'AI agent connection',
  helpButton: 'How does it work?',
  help: [
    'The game has no AI of its own. This switch only opens a connection point that an AI program on this computer can plug into.',
    'Switching it on does nothing by itself. You need such a program, for example Claude Desktop, ChatGPT, Claude Code or Codex.',
    'The AI can read the whole map, write scripts and texts (translations too), place units and set up players. It does not change terrain or landscape, add players or save the map.',
    'Switch it on, pick your program on the “Connect” tab and follow the steps. Then you write to the AI in that program, and it changes the map in the editor.',
  ],
  offSummary:
    'Off. Switch it on and an AI agent on this computer can read and change the open map while this editor is open. You can undo each of its changes like your own.',
  onSummary: 'On: an agent can connect while this editor is open.',
  moved: 'Port {port} was taken, so the address changed. Clients set up earlier need the new address.',
  portsTaken:
    'The connection did not start: port {port} and the ones after it are taken by other programs. Close one of them and switch the connection on again.',
  notStarted: 'The connection did not start. Switch it on again, or restart the game.',
  address: 'Server address',
  pages: { connect: 'Connect', activity: 'Activity' },
  clientsLabel: 'Client',
  kinds: { app: 'Apps', editor: 'Code editors', terminal: 'Terminal', other: 'Other' },
  otherClient: 'Other client',
  clients: {
    claudeDesktop: {
      save: 'Save the extension. It finds the editor on its own, so a changed address needs no new one.',
      settings: 'In Claude Desktop open Settings (Cmd+, on a Mac, Ctrl+, on Windows).',
      desktopApp: 'Choose "Desktop app" at the bottom of the list on the left.',
      manage: 'Next to "Extensions" click "Manage".',
      drop: 'Drop the saved file on that page, or choose "Advanced settings" > "Install Extension…" and pick it.',
      confirm:
        'Confirm with "Install". In a new chat Claude sees the editor\'s tools while the editor is open with the connection on.',
      warning:
        'Not "Plugins" and not the chat window: both only attach the file or refuse it, and install nothing.',
      alternative: 'You can also double-click the saved file in Finder or File Explorer.',
    },
    chatgpt: {
      open: 'In the ChatGPT desktop app open Settings > MCP servers and choose Add server.',
      add: 'Enter the name northland-editor, choose Streamable HTTP and paste the address:',
      save: 'Choose Save, then Restart.',
      note: 'ChatGPT in a browser cannot reach a server on this computer. The ChatGPT app, Codex CLI and the Codex extension share this setting.',
    },
    cursor: {
      open: 'Open ~/.cursor/mcp.json in your home folder, or .cursor/mcp.json in a project to use the server there only.',
      paste: 'Add the server to it:',
      enable: "Check in Cursor's MCP settings that the server is switched on.",
    },
    vscode: {
      open: 'GitHub Copilot reads servers from ~/.copilot/mcp-config.json. Open that file, or run MCP: Add Server from the Command Palette and choose Global, then Copilot Global.',
      paste: 'Add the server to it:',
    },
    windsurf: {
      open: 'In Windsurf open the MCP menu in the Cascade panel and choose Open MCP config file.',
      paste: 'Add the server to it:',
      refresh: 'Save the file and press the refresh button in the MCP settings.',
    },
    jetbrains: {
      open: 'Open Settings | Tools | AI Assistant | Model Context Protocol (MCP) and click Add.',
      paste: 'Choose HTTP and paste:',
      apply: 'Click OK, then Apply.',
      note: 'This is AI Assistant in IntelliJ IDEA, PyCharm, WebStorm and the other JetBrains IDEs.',
    },
    cline: {
      open: 'In the Cline panel click MCP Servers, open the Configure tab and choose Configure MCP Servers.',
      paste: 'Add the server to the file:',
      note: 'Keep "type": "streamableHttp". Without it Cline uses the older SSE transport and cannot connect.',
    },
    trae: {
      open: 'In Trae open Settings > MCP and choose Add > Create Manually. In the Agent window pick the Local environment.',
      paste: 'Paste the entry:',
      confirm: 'Click Confirm.',
    },
    claudeCode: {
      run: 'Run this in a terminal:',
      check: 'In Claude Code type /mcp to see whether it is connected.',
    },
    codex: {
      paste: 'Add this to ~/.codex/config.toml:',
      check: 'In Codex type /mcp to see the connected servers.',
      note: 'The ChatGPT desktop app and the Codex extension read the same file.',
    },
    gemini: {
      run: 'Run this in a terminal:',
      check: 'In Gemini CLI type /mcp to see whether it is connected.',
    },
    qwen: {
      run: 'Run this in a terminal:',
      check: 'In Qwen Code type /mcp to see whether it is connected.',
    },
    opencode: {
      run: 'Run this in a terminal:',
      check: "Start a new session, and the editor's tools are there.",
    },
    other: {
      address: 'Any MCP client with Streamable HTTP connects at this address, without signing in:',
      json: 'Many clients take this entry in their JSON settings:',
      note: "The address key may be called url, serverUrl or httpUrl; the client's documentation says which. Where it asks for a transport or type, choose Streamable HTTP, not SSE. A client that runs servers only over stdio, and any page in a browser, cannot connect.",
    },
    chat: {
      ask: "That's it. Now just write in the chat, in your own words, what you want done with the map open in the editor. For example:",
      examples: [
        'Tell me what happens on this map.',
        'Add a goal: gather 20 wood, with 3 carriers as the reward.',
        'Check the map for mistakes.',
      ],
      ready:
        'The game has to be running, with a map open in the editor and the connection on. You can undo every change: Ctrl+Z, or "Undo agent changes" on the Activity tab.',
    },
    thenAsk: 'Then ask the agent about the map open in the editor.',
  },
  saveExtension: 'Save the extension for Claude Desktop',
  extensionSaved: 'Saved {name}.',
  extensionFailed: 'The extension could not be saved.',
  showInFolder: 'Show in folder',
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Copying failed. Select the text and copy it yourself.',
  web: 'The AI agent connection works only in the desktop version of the game. Install it to use AI.',
  download: 'Download the desktop version',
  activity: {
    working: 'The agent is working…',
    log: 'Agent calls',
    empty:
      "The agent's calls will appear here: what it read, and each change with its note. Every change is an ordinary step you can undo like your own.",
    kinds: {
      read: 'read',
      change: 'change',
      unchanged: 'no change',
      refused: 'refused',
      failed: 'failed',
      check: 'check',
    },
    reads: { one: '{count} read', few: '{count} reads', many: '{count} reads' },
    changed: {
      one: 'The agent changed the map in {count} step.',
      few: 'The agent changed the map in {count} steps.',
      many: 'The agent changed the map in {count} steps.',
    },
    rollBack: 'Undo agent changes',
    rollback: {
      title: "Undo the agent's changes?",
      undoes: {
        one: "This undoes {count} step made since the agent's first change.",
        few: "This undoes {count} steps made since the agent's first change.",
        many: "This undoes {count} steps made since the agent's first change.",
      },
      yours: {
        one: '{count} of them is yours: the history is a single line, so your steps in between cannot be kept.',
        few: '{count} of them are yours: the history is a single line, so your steps in between cannot be kept.',
        many: '{count} of them are yours: the history is a single line, so your steps in between cannot be kept.',
      },
      since:
        "The agent's changes count from its first change after the connection was switched on, the map was opened or its changes were last undone.",
      restoreHint: 'Until you make a new change, "Restore" in the message brings the steps back.',
      cancel: 'Cancel',
      confirm: 'Undo changes',
      done: {
        one: "Undid {count} step: the map is as it was before the agent's changes.",
        few: "Undid {count} steps: the map is as it was before the agent's changes.",
        many: "Undid {count} steps: the map is as it was before the agent's changes.",
      },
      restore: 'Restore',
      restored: {
        one: 'Restored {count} step.',
        few: 'Restored {count} steps.',
        many: 'Restored {count} steps.',
      },
      restoreGone: 'The steps can no longer be restored: the map changed since.',
    },
  },
} as const;
