import { request } from 'node:http';
import { AGENT_CALL_TIMEOUT_MS, RETRY_ADVICE } from '../bridge.js';
import { LOOPBACK_ADDRESS, MCP_PATH } from '../http.js';
import type { AgentListing } from '../listing.js';
import {
  answerMcp,
  INTERNAL_ERROR,
  type McpServer,
  METHOD_HEADER,
  NAME_HEADER,
  PROTOCOL_VERSION_HEADER,
  PROTOCOL_VERSION_META,
  type ToolAnswer,
} from '../rpc.js';

/*
 * One stdio message of a client that cannot reach a local HTTP server (Claude Desktop), sent on to the
 * shell's server as the Streamable HTTP transport wants it: one POST per message with the headers that
 * mirror its body. While nothing answers there, the same protocol handler answers from the build-time
 * listing, and every tool call says how to bring the game up.
 */

/** What a tool call answers while nothing serves: the game is not running, no map is open in its editor
 *  or its AI connection is off. */
export const GAME_UNREACHABLE: ToolAnswer = {
  text: "gameNotRunning  The map editor is not reachable: Open Northland is not running, no map is open in its map editor, or its AI connection is switched off. Ask the player to start the game, open a map in the map editor and switch the AI connection on with the AI button in the editor's top bar, then call again.",
  isError: true,
};

/** What a tool call answers while the game's settings file is of another version than the extension:
 *  the game was updated, or rolled back, since the player saved it. */
export const EXTENSION_OUTDATED: ToolAnswer = {
  text: "extensionOutdated  This Claude Desktop extension and the installed Open Northland are of different versions, so it cannot tell whether the game's AI connection is on. Ask the player to save the extension again with the button in the AI panel of the map editor (the AI button in the editor's top bar) and install the saved file in Claude Desktop, then call again.",
  isError: true,
};

/** How long a POST waits for the shell's answer. A tool call waits in the shell behind the calls before
 *  it, each for up to the bridge's `AGENT_CALL_TIMEOUT_MS`, so this may run out before the shell answers:
 *  the call is then answered as timed out, and may still run. */
export const POST_TIMEOUT_MS = AGENT_CALL_TIMEOUT_MS * 2;
const MS_PER_SECOND = 1000;
/** The largest answer read; the shell's answers stay under a hundred kilobytes. */
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;
const HTTP_ACCEPTED = 202;
const HTTP_PAYLOAD_TOO_LARGE = 413;
/** A header value that is no plain printable ASCII travels as the transport's Base64 sentinel. */
const PLAIN_HEADER = /^[\x20-\x7e]*$/;

type Json = Readonly<Record<string, unknown>>;
export type Headers = Readonly<Record<string, string>>;

/** What one POST came to: the server's answer; nothing, as when no server listens, the connection was
 *  cut or the call was cancelled; or no answer within the time the POST waits. */
export type PostOutcome =
  | {
      readonly kind: 'answered';
      readonly status: number;
      readonly contentType: string | undefined;
      readonly body: string;
    }
  | { readonly kind: 'silent' }
  | { readonly kind: 'timedOut' };

/** Posts one message to the server at `port`. */
export type Post = (
  port: number,
  body: string,
  headers: Headers,
  signal: AbortSignal,
) => Promise<PostOutcome>;

const SILENT: PostOutcome = { kind: 'silent' };
const TIMED_OUT: PostOutcome = { kind: 'timedOut' };

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const headerValue = (value: string): string =>
  PLAIN_HEADER.test(value) ? value : `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;

/**
 * The headers a message travels with: a message carrying its revision in `_meta` mirrors it, its method
 * and a tool call's name; any other speaks the revision `initialize` agreed on, when there was one.
 */
export function headersFor(message: unknown, agreed: string | null): Headers {
  if (!isObject(message) || typeof message.method !== 'string')
    return agreed === null ? {} : { [PROTOCOL_VERSION_HEADER]: agreed };
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const version = meta[PROTOCOL_VERSION_META];
  if (typeof version !== 'string')
    return agreed === null || message.method === 'initialize' ? {} : { [PROTOCOL_VERSION_HEADER]: agreed };
  const name = message.method === 'tools/call' && typeof params.name === 'string' ? params.name : null;
  return {
    [PROTOCOL_VERSION_HEADER]: version,
    [METHOD_HEADER]: message.method,
    ...(name === null ? {} : { [NAME_HEADER]: headerValue(name) }),
  };
}

/** The revision an answer to `initialize` agreed on, else null. */
export function agreedVersion(answer: unknown): string | null {
  if (!isObject(answer) || !isObject(answer.result)) return null;
  const { protocolVersion } = answer.result;
  return typeof protocolVersion === 'string' ? protocolVersion : null;
}

/** Posts to the shell's server over the loopback, waiting up to `timeoutMs` for its answer; refuses
 *  nothing itself and never follows a redirect. Throws, before sending anything, on a header value that
 *  HTTP does not admit. */
export const postToShellWithin =
  (timeoutMs: number): Post =>
  (port, body, headers, signal) =>
    new Promise((resolve) => {
      let timedOut = false;
      const ended = (): void => resolve(timedOut ? TIMED_OUT : SILENT);
      const sent = request(
        {
          host: LOOPBACK_ADDRESS,
          port,
          path: MCP_PATH,
          method: 'POST',
          headers: {
            ...headers,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'content-length': Buffer.byteLength(body),
          },
          signal,
          timeout: timeoutMs,
        },
        (response) => {
          const chunks: Buffer[] = [];
          let bytes = 0;
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > MAX_ANSWER_BYTES) response.destroy();
            else chunks.push(chunk);
          });
          response.on('end', () =>
            resolve({
              kind: 'answered',
              status: response.statusCode ?? 0,
              contentType: response.headers['content-type'],
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          // After `end` this changes nothing; before it, the answer was cut off.
          response.on('close', ended);
        },
      );
      sent.on('timeout', () => {
        timedOut = true;
        sent.destroy();
      });
      sent.on('error', ended);
      sent.end(body);
    });

export const postToShell: Post = postToShellWithin(POST_TIMEOUT_MS);

/** The JSON-RPC message or batch in an answer of the shell's server; null for anything else, such as a
 *  refusal by HTTP status or another program that took the port. */
function rpcAnswerOf(answer: Extract<PostOutcome, { kind: 'answered' }>): Json | readonly Json[] | null {
  if (!answer.contentType?.toLowerCase().startsWith('application/json')) return null;
  try {
    const value: unknown = JSON.parse(answer.body);
    if (Array.isArray(value)) return value.every(isObject) ? value : null;
    return isObject(value) && value.jsonrpc === '2.0' ? value : null;
  } catch {
    return null;
  }
}

/** Where the profile's settings say the shell serves: at a port, nowhere while the switch is off, or
 *  unknown while the file is of another version than this proxy's. */
export type ShellAddress =
  | { readonly kind: 'port'; readonly port: number }
  | { readonly kind: 'off' }
  | { readonly kind: 'otherVersion' };

/** How the relay found the shell for one message: answering, or not, and where; a line that is no
 *  JSON is answered without asking it. */
export type Reach =
  | { readonly kind: 'answered' }
  | { readonly kind: 'unreachable'; readonly address: ShellAddress }
  | { readonly kind: 'refused'; readonly port: number; readonly status: number }
  | { readonly kind: 'timedOut'; readonly port: number }
  | { readonly kind: 'notJson' };

const isRequest = (value: unknown): value is Json & { readonly id: string | number } =>
  isObject(value) &&
  typeof value.method === 'string' &&
  (typeof value.id === 'string' || typeof value.id === 'number');

/** A JSON-RPC error saying `text` for each request in `message`, a batch's as a batch; null when it
 *  holds none, as a notification or a line that is no JSON. */
export function errorAnswersFor(message: unknown, text: string): Json | readonly Json[] | null {
  const errorFor = (value: unknown): Json | null =>
    isRequest(value)
      ? { jsonrpc: '2.0', id: value.id, error: { code: INTERNAL_ERROR, message: text } }
      : null;
  if (!Array.isArray(message)) return errorFor(message);
  const errors = message.map(errorFor).filter((error): error is Json => error !== null);
  return errors.length === 0 ? null : errors;
}

const refusedText = (port: number, status: number): string =>
  status === HTTP_PAYLOAD_TOO_LARGE
    ? `The game's server at port ${port} refused the message as too large (HTTP ${status}); split it into smaller calls.`
    : `The server at port ${port} answered HTTP ${status} instead of an MCP message; the game's map editor may have failed to answer, or another program holds the port.`;

const TIMED_OUT_TEXT = `The game did not answer within ${POST_TIMEOUT_MS / MS_PER_SECOND} seconds. Tool calls wait in the map editor for the calls before them, so this one may still run or have run. ${RETRY_ADVICE}`;

export interface RelaySetup {
  readonly listing: AgentListing;
  /** The version the listing's answers report while the shell is unreachable. */
  readonly version: string;
  readonly post: Post;
}

/** What one message is answered with: a body to write, or none, and how the shell was reached. */
export interface Relayed {
  readonly body: Json | readonly Json[] | null;
  readonly reach: Reach;
}

/** The relay of one client: forwards each message, or answers it from the listing. */
export function createRelay({ listing, version, post }: RelaySetup): {
  relay(text: string, address: ShellAddress, signal: AbortSignal): Promise<Relayed>;
} {
  const offlineAs = (answer: ToolAnswer): McpServer => ({ ...listing, version, call: async () => answer });
  const unreachable = offlineAs(GAME_UNREACHABLE);
  const outdated = offlineAs(EXTENSION_OUTDATED);
  let agreed: string | null = null;
  return {
    async relay(text, address, signal) {
      let message: unknown = null;
      let parsed = true;
      try {
        message = JSON.parse(text);
      } catch {
        parsed = false;
      }
      const headers = headersFor(message, agreed);
      const initialize = isObject(message) && message.method === 'initialize';
      // A line that is no JSON is answered here with the parse error the server would give.
      const outcome =
        !parsed || address.kind !== 'port' ? SILENT : await post(address.port, text, headers, signal);
      let relayed: Relayed;
      if (outcome.kind === 'answered' && outcome.status === HTTP_ACCEPTED) {
        relayed = { body: null, reach: { kind: 'answered' } };
      } else if (outcome.kind === 'answered' && address.kind === 'port') {
        const answer = rpcAnswerOf(outcome);
        relayed =
          answer !== null
            ? { body: answer, reach: { kind: 'answered' } }
            : {
                body: errorAnswersFor(message, refusedText(address.port, outcome.status)),
                reach: { kind: 'refused', port: address.port, status: outcome.status },
              };
      } else if (outcome.kind === 'timedOut' && address.kind === 'port') {
        relayed = {
          body: errorAnswersFor(message, TIMED_OUT_TEXT),
          reach: { kind: 'timedOut', port: address.port },
        };
      } else {
        const offline = address.kind === 'otherVersion' ? outdated : unreachable;
        const local = await answerMcp(offline, { body: text, header: (name) => headers[name], signal });
        relayed = {
          body: local.body,
          reach: parsed ? { kind: 'unreachable', address } : { kind: 'notJson' },
        };
      }
      if (initialize) agreed = agreedVersion(relayed.body) ?? agreed;
      return relayed;
    },
  };
}
