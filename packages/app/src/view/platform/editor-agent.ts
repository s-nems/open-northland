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
  /** Shows the extension this run last saved in the system file manager; false when there is none or
   *  it is gone. The page never learns where it is. */
  revealClaudeExtension(): Promise<boolean>;
}

/** `window.desktop.editorAgent` whole: what the popover uses, and whether this page has a map open in
 *  the editor, which the shell's server runs only for. */
export interface ShellEditorAgent extends DesktopEditorAgent {
  editorOpen(open: boolean): void;
}

/** What answers the agent's calls while a map is open in the editor. */
export interface EditorAgentHost {
  call(name: string, args: unknown): Promise<EditorAgentReply>;
}

/** The refusal of a call while no map is open in the editor. */
export const NO_MAP_REPLY: EditorAgentReply = {
  text: 'noMap  No map is open in the editor. Ask the player to open a map in the map editor, then call again.',
  isError: true,
};
const OPENING: EditorAgentReply = {
  text: 'mapOpening  The editor is still opening a map. Call again in a moment.',
  isError: true,
};
const FAILED: EditorAgentReply = {
  text: 'internal  The editor failed while answering. Ask the player to open the map again, then call again.',
  isError: true,
};
/** How long a call waits for the map being opened to take calls before it is told to call again; well
 *  inside the shell's two minutes for one call. */
export const HOST_OPENING_WAIT_MS = 20_000;

/** How long the page waits after its last map closed before it tells the shell the editor closed. A map
 *  switch tears the old session down just before the next map's opening attaches, so it keeps the server. */
export const EDITOR_LEAVE_GRACE_MS = 1_000;

/** The host of the map open in the editor, which resolves once it takes calls, or null when the map
 *  closed first; null while no map is open. */
let host: Promise<EditorAgentHost | null> | null = null;
/** The hosts attached and not yet detached: a map open or being opened while above zero. */
let attached = 0;
/** What the shell was last told: whether a map is open in the editor. */
let toldOpen = false;
let leaving: ReturnType<typeof setTimeout> | undefined;
let served = false;
const offListeners = new Set<() => void>();

/** Logs a call the page serves: the answer takes its reply, or 'threw' when answering it failed. */
export type EditorAgentCallLog = (name: string, args: unknown) => (end: EditorAgentReply | 'threw') => void;
let callLog: EditorAgentCallLog | null = null;

/** Logs every call that comes from now on through `log`, in place of the log before; the answer
 *  stops it. Before any log is set, as before the editor's agent modules loaded, calls go unlogged. */
export function logEditorAgentCalls(log: EditorAgentCallLog): () => void {
  callLog = log;
  return () => {
    if (callLog === log) callLog = null;
  };
}

function shellEditorAgent(): ShellEditorAgent | null {
  return typeof window === 'undefined' ? null : (window.desktop?.editorAgent ?? null);
}

export function desktopEditorAgent(): DesktopEditorAgent | null {
  return shellEditorAgent();
}

function tellEditorOpen(open: boolean): void {
  if (toldOpen === open) return;
  toldOpen = open;
  shellEditorAgent()?.editorOpen(open);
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

/** The attached host's reply, that a map is still opening or that none is; 'threw' when the host or
 *  the opening map failed. */
async function hostReply(name: string, args: unknown): Promise<EditorAgentReply | 'threw'> {
  try {
    const attached = await attachedHost();
    if (attached === 'opening') return OPENING;
    return attached === null ? NO_MAP_REPLY : await attached.call(name, args);
  } catch {
    return 'threw';
  }
}

/** The answer to an agent's call, logged as it came and as it ended. */
export async function answerEditorAgent(name: string, args: unknown): Promise<EditorAgentReply> {
  const ended = callLog?.(name, args);
  const reply = await hostReply(name, args);
  ended?.(reply);
  return reply === 'threw' ? FAILED : reply;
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
 *  a call meanwhile waits for it. `pending` resolves null when the map closes before its host is ready.
 *  While any host is attached the shell is told a map is open in the editor. */
export function attachEditorAgentHost(pending: Promise<EditorAgentHost | null>): () => void {
  host = pending;
  attached += 1;
  clearTimeout(leaving);
  tellEditorOpen(true);
  let detached = false;
  return () => {
    if (detached) return;
    detached = true;
    if (host === pending) host = null;
    attached -= 1;
    if (attached > 0) return;
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      if (attached === 0) tellEditorOpen(false);
    }, EDITOR_LEAVE_GRACE_MS);
  };
}

/** Holds the editor open while a map is being opened, before its session attaches the map's host: a
 *  call meanwhile waits for that host. The answer lets go, once the session attached or the map failed. */
export function holdOpeningMap(): () => void {
  let done: () => void = () => undefined;
  const placeholder = new Promise<null>((resolve) => {
    done = () => resolve(null);
  });
  const detach = attachEditorAgentHost(placeholder);
  return () => {
    detach();
    done();
  };
}
