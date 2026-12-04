/** The top bar's switch for an AI agent's connection, and how to connect a client. Client names, file
 *  paths and the snippets themselves stay untranslated. */
export const agent = {
  button: 'AI',
  on: 'AI agent connection: on',
  off: 'AI agent connection: off',
  failed: 'AI agent connection: did not start',
  title: 'AI agent connection',
  allows:
    'An AI agent on this computer can read and change the map open in the editor. Every change it makes is an ordinary undo step.',
  offHint: 'Switch it on to connect an agent such as Claude Code, Codex CLI or Cursor.',
  address: 'Address for the agent',
  moved: 'Port {port} was taken, so the address changed. Clients set up earlier need the new address.',
  portsTaken:
    'The connection did not start: port {port} and the ones after it are taken by other programs. Close one of them and switch the connection on again.',
  notStarted: 'The connection did not start. Switch it on again, or restart the game.',
  claudeCode: 'Claude Code: run this in a terminal.',
  codex: 'Codex CLI: add this to ~/.codex/config.toml.',
  cursor: 'Cursor: add this entry to ~/.cursor/mcp.json.',
  claudeDesktop:
    'Claude Desktop: save the extension, then double-click the file or drag it into the Claude Desktop window and confirm the installation.',
  saveExtension: 'Save the extension for Claude Desktop',
  extensionSaved: 'Saved {name}.',
  extensionFailed: 'The extension could not be saved.',
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Copying failed. Select the text and copy it yourself.',
  web: 'The AI agent connection works only in the desktop version of the game. Install it to use AI.',
  download: 'Download the desktop version',
  activity: {
    working: 'The agent is working…',
    log: 'Agent calls',
    outcomes: { applied: 'applied', unchanged: 'no change', refused: 'refused', failed: 'failed' },
    changed: {
      one: 'The agent changed the map in {count} step.',
      few: 'The agent changed the map in {count} steps.',
      many: 'The agent changed the map in {count} steps.',
    },
    rollBack: 'Return to before the chat',
    rollback: {
      title: 'Return to before the chat?',
      undoes: {
        one: 'This undoes {count} step made since the agent started working.',
        few: 'This undoes {count} steps made since the agent started working.',
        many: 'This undoes {count} steps made since the agent started working.',
      },
      yours: {
        one: '{count} of them is yours: the history is a single line, so your steps in between cannot be kept.',
        few: '{count} of them are yours: the history is a single line, so your steps in between cannot be kept.',
        many: '{count} of them are yours: the history is a single line, so your steps in between cannot be kept.',
      },
      chat: "The chat starts at the agent's first change after the connection was switched on, the map was opened or the last return.",
      restoreHint: 'Until you make a new change, "Restore" in the message brings the steps back.',
      cancel: 'Cancel',
      confirm: 'Undo steps',
      done: {
        one: 'Undid {count} step: the map is as it was before the chat.',
        few: 'Undid {count} steps: the map is as it was before the chat.',
        many: 'Undid {count} steps: the map is as it was before the chat.',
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
