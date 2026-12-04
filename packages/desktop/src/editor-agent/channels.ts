/** IPC channels of `window.desktop.editorAgent`: the page serves the tool calls of the shell's local server. */
export const EDITOR_AGENT_STATUS_CHANNEL = 'editor-agent:status';
/** The page sends it once it serves calls; a page load or a crash ends that. */
export const EDITOR_AGENT_SERVE_CHANNEL = 'editor-agent:serve';
/** The shell sends a call (`AgentCall`) to the page, which answers on the reply channel with its id. */
export const EDITOR_AGENT_CALL_CHANNEL = 'editor-agent:call';
export const EDITOR_AGENT_REPLY_CHANNEL = 'editor-agent:reply';
/** The page switches the server on or off with a boolean and gets the new status back. */
export const EDITOR_AGENT_SET_ENABLED_CHANNEL = 'editor-agent:set-enabled';
/** The page says with a boolean whether a map is open in its editor, which the server runs only for. */
export const EDITOR_AGENT_EDITOR_OPEN_CHANNEL = 'editor-agent:editor-open';
/** The shell sends each new status to the page. */
export const EDITOR_AGENT_CHANGED_CHANNEL = 'editor-agent:changed';
/** The page asks the shell to save the Claude Desktop extension; it answers a `ClaudeBundleSave`. */
export const EDITOR_AGENT_SAVE_BUNDLE_CHANNEL = 'editor-agent:save-claude-bundle';
/** The page asks the shell to show the extension it last saved in the file manager; it answers whether
 *  there was one to show. */
export const EDITOR_AGENT_REVEAL_BUNDLE_CHANNEL = 'editor-agent:reveal-claude-bundle';
