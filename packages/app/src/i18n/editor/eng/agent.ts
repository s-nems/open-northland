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
  claudeDesktop: 'Claude Desktop cannot connect to this version yet.',
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Copying failed. Select the text and copy it yourself.',
  web: 'The AI agent connection works only in the desktop version of the game. Install it to use AI.',
  download: 'Download the desktop version',
} as const;
