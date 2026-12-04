/** IPC channels of `window.desktop.editorAgent`: the page serves the tool calls of the shell's local server. */
export const EDITOR_AGENT_STATUS_CHANNEL = 'editor-agent:status';
/** The page sends it once it serves calls; a page load or a crash ends that. */
export const EDITOR_AGENT_SERVE_CHANNEL = 'editor-agent:serve';
/** The shell sends a call (`AgentCall`) to the page, which answers on the reply channel with its id. */
export const EDITOR_AGENT_CALL_CHANNEL = 'editor-agent:call';
export const EDITOR_AGENT_REPLY_CHANNEL = 'editor-agent:reply';
