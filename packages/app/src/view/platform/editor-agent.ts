/** What a tool call answers an AI agent: its text and whether it is a refusal. */
export interface EditorAgentReply {
  readonly text: string;
  readonly isError: boolean;
}

/** Why a server the player switched on holds no port: every port it tried was taken, or it failed. */
export type EditorAgentFailure = 'portsTaken' | 'notStarted';

/** The shell's switch for an agent's server, as `packages/desktop` reports it. */
export interface EditorAgentStatus {
  readonly enabled: boolean;
  /** The port the server listens on; null while it holds none. */
  readonly port: number | null;
  /** The port the player's clients were told; a `port` beside it means the address changed. */
  readonly defaultPort: number;
  readonly failed?: EditorAgentFailure;
}

/** How saving the Claude Desktop extension ended: the file's name, the player's cancel, or a failure. */
export type ClaudeExtensionSave =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

/** `window.desktop.editorAgent`: the shell's local server an AI agent calls the editor's tools through.
 *  The page serves every call; the shell sends one at a time. */
export interface DesktopEditorAgent {
  serve(handler: (name: string, args: unknown) => Promise<EditorAgentReply>): void;
  status(): Promise<EditorAgentStatus>;
  /** Switches the server on or off, remembered across launches; answers the new status. */
  setEnabled(on: boolean): Promise<EditorAgentStatus>;
  /** Calls `listener` with each new status; the answer stops it. */
  subscribe(listener: (status: EditorAgentStatus) => void): () => void;
  /** Asks the player where to save the extension that connects Claude Desktop, and saves it there. */
  saveClaudeExtension(): Promise<ClaudeExtensionSave>;
}

/** What answers the agent's calls while a map is open in the editor. */
export interface EditorAgentHost {
  call(name: string, args: unknown): Promise<EditorAgentReply>;
}

const NO_MAP: EditorAgentReply = {
  text: 'noMap  No map is open in the editor. Ask the player to open a map in the map editor, then call again.',
  isError: true,
};
const OPENING: EditorAgentReply = {
  text: 'The editor is still opening a map. Call again in a moment.',
  isError: true,
};
const FAILED: EditorAgentReply = {
  text: 'internal  The editor failed while answering. Ask the player to open the map again, then call again.',
  isError: true,
};
/** How long a call waits for the map being opened to take calls before it is told to call again; well
 *  inside the shell's two minutes for one call. */
export const HOST_OPENING_WAIT_MS = 20_000;

/** The host of the map open in the editor, which resolves once it takes calls, or null when the map
 *  closed first; null while no map is open. */
let host: Promise<EditorAgentHost | null> | null = null;
let served = false;
const offListeners = new Set<() => void>();

export function desktopEditorAgent(): DesktopEditorAgent | null {
  return typeof window === 'undefined' ? null : (window.desktop?.editorAgent ?? null);
}

/** The host that takes calls, waiting up to {@link HOST_OPENING_WAIT_MS} for one being opened, the map
 *  that opens next included when one closes first: 'opening' past that, null with no map open. */
async function attachedHost(): Promise<EditorAgentHost | 'opening' | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<'opening'>((resolve) => {
    timer = setTimeout(() => resolve('opening'), HOST_OPENING_WAIT_MS);
  });
  try {
    for (let pending = host; pending !== null; pending = host) {
      const attached = await Promise.race([pending, expired]);
      if (attached !== null) return attached;
      if (host === pending) return null;
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The answer to an agent's call: the attached host's, that a map is still opening, or that none is. */
export async function answerEditorAgent(name: string, args: unknown): Promise<EditorAgentReply> {
  try {
    const attached = await attachedHost();
    if (attached === 'opening') return OPENING;
    return attached === null ? NO_MAP : await attached.call(name, args);
  } catch {
    return FAILED;
  }
}

/** Serves the agent's calls from this page, once; a browser has no shell to serve. */
export function serveEditorAgent(): void {
  const agent = desktopEditorAgent();
  if (agent === null || served) return;
  served = true;
  agent.serve(answerEditorAgent);
  let enabled = false;
  agent.subscribe((status) => {
    const switchedOff = enabled && !status.enabled;
    enabled = status.enabled;
    if (switchedOff) for (const listener of offListeners) listener();
  });
  void agent.status().then((status) => {
    enabled ||= status.enabled;
  });
}

/** Calls `listener` each time the player switches the agent's server off, which ends the agent's
 *  session on this page; the answer stops it. */
export function onEditorAgentOff(listener: () => void): () => void {
  offListeners.add(listener);
  return () => {
    offListeners.delete(listener);
  };
}

/** The host `pending` resolves to answers the agent's calls until the returned function detaches it;
 *  a call meanwhile waits for it. `pending` resolves null when the map closes before its host is ready. */
export function attachEditorAgentHost(pending: Promise<EditorAgentHost | null>): () => void {
  host = pending;
  return () => {
    if (host === pending) host = null;
  };
}
