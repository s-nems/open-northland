import type { ToolAnswer } from './rpc.js';

/** How long a call waits for the page: a write on a large map with its checks takes seconds, so this
 *  only catches a page that stopped answering. */
export const AGENT_CALL_TIMEOUT_MS = 120_000;

/** A tool call as the shell sends it to the page. */
export interface AgentCall {
  readonly id: number;
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
}

/** The shell's side of the page that serves the agent's tools. */
export interface AgentBridge {
  /** Sends a call to the page once the calls before it are answered, and resolves with its answer. */
  call(name: string, args: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<ToolAnswer>;
  /** The page serves calls from now on. */
  serve(): void;
  /** The page's answer `{ id, reply }` to the call in flight; anything else is dropped. */
  reply(message: unknown): void;
  /** The page went away: it loads another document, crashed or closed. */
  pageGone(): void;
  /** The server stops: the call in flight and every call waiting answer `answer`, and none is sent. */
  stop(answer: ToolAnswer): void;
}

/** How an agent retries a call whose outcome it cannot know. */
export const RETRY_ADVICE =
  'Read the header of your next answer before retrying, and send a retried apply_edits with the same request_id.';
const NOT_SERVING: ToolAnswer = {
  text: 'The game is not ready to answer: it is starting or loading a page. Call again in a few seconds.',
  isError: true,
};
const PAGE_GONE: ToolAnswer = {
  text: `The game page closed or reloaded while the call ran, so it may or may not have been applied. ${RETRY_ADVICE}`,
  isError: true,
};
const TIMED_OUT: ToolAnswer = {
  text: `The editor did not answer within ${AGENT_CALL_TIMEOUT_MS / 1000} seconds; the call may still have been applied. ${RETRY_ADVICE}`,
  isError: true,
};
const MALFORMED: ToolAnswer = {
  text: `The editor's answer did not arrive whole; the call may have been applied. ${RETRY_ADVICE}`,
  isError: true,
};
/** What a call its client gave up on answers; nobody reads it. */
const CANCELLED: ToolAnswer = { text: 'The call was cancelled before it was sent.', isError: true };

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

function answerOf(reply: unknown): ToolAnswer | null {
  if (!isObject(reply) || typeof reply.text !== 'string' || typeof reply.isError !== 'boolean') return null;
  return { text: reply.text, isError: reply.isError };
}

/** A bridge that sends calls through `send`, which answers false while no page can take one. */
export function createAgentBridge(
  send: (call: AgentCall) => boolean,
  timeoutMs: number = AGENT_CALL_TIMEOUT_MS,
): AgentBridge {
  let serving = false;
  let lastId = 0;
  let inFlight: { readonly id: number; settle(answer: ToolAnswer): void } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  /** Counts the stops; a call that waited across one answers what that stop said. */
  let generation = 0;
  let stopped: ToolAnswer = CANCELLED;

  const run = (
    name: string,
    args: AgentCall['args'],
    signal: AbortSignal,
    queuedIn: number,
  ): Promise<ToolAnswer> => {
    if (queuedIn !== generation) return Promise.resolve(stopped);
    if (signal.aborted) return Promise.resolve(CANCELLED);
    if (!serving) return Promise.resolve(NOT_SERVING);
    lastId += 1;
    const id = lastId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(TIMED_OUT), timeoutMs);
      const settle = (answer: ToolAnswer): void => {
        clearTimeout(timer);
        if (inFlight?.id === id) inFlight = null;
        resolve(answer);
      };
      inFlight = { id, settle };
      let sent = false;
      try {
        sent = send({ id, name, args });
      } finally {
        if (!sent) settle(NOT_SERVING);
      }
    });
  };

  return {
    call(name, args, signal) {
      const queuedIn = generation;
      const answer = queue.then(() => run(name, args, signal, queuedIn));
      queue = answer.catch(() => undefined);
      return answer;
    },
    serve() {
      serving = true;
    },
    reply(message) {
      if (!isObject(message) || inFlight === null || message.id !== inFlight.id) return;
      inFlight.settle(answerOf(message.reply) ?? MALFORMED);
    },
    pageGone() {
      serving = false;
      inFlight?.settle(PAGE_GONE);
    },
    stop(answer) {
      generation += 1;
      stopped = answer;
      inFlight?.settle(answer);
    },
  };
}
