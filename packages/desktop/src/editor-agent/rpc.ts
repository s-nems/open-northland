import type { ListedTool } from '@open-northland/editor-agent/tools';

/*
 * A tools-only MCP server without sessions, written to the published Model Context Protocol
 * specification: revision 2026-07-28 (every request carries its version and the client's capabilities in
 * `_meta` and the matching `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers; no
 * `initialize`; `server/discover`; `resultType` on every result) and the handshake revisions
 * 2025-11-25, 2025-06-18 and 2025-03-26 (`initialize`, `ping`; a request without a version header
 * speaks 2025-03-26, the only one whose POST may carry a JSON-RPC batch). Their Streamable HTTP
 * transport is answered with one JSON object per POST, never a stream, and a notification with 202.
 */

/** The served revisions, newest first: per-request metadata, then the `initialize` handshake. */
export const MODERN_VERSIONS: readonly string[] = ['2026-07-28'];
/** What `initialize` answers a client that asks for a version it does not take. */
const LATEST_LEGACY_VERSION = '2025-11-25';
export const LEGACY_VERSIONS: readonly string[] = [LATEST_LEGACY_VERSION, '2025-06-18', '2025-03-26'];
const SUPPORTED_VERSIONS: readonly string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
/** The revision a request without a version header speaks, which alone took batches. */
const HEADERLESS_VERSION = '2025-03-26';

export const PROTOCOL_VERSION_HEADER = 'mcp-protocol-version';
export const METHOD_HEADER = 'mcp-method';
export const NAME_HEADER = 'mcp-name';
export const PROTOCOL_VERSION_META = 'io.modelcontextprotocol/protocolVersion';
export const CLIENT_CAPABILITIES_META = 'io.modelcontextprotocol/clientCapabilities';
const SERVER_INFO_META = 'io.modelcontextprotocol/serverInfo';
/** A header value that is no plain ASCII arrives as `=?base64?<utf-8 in base64>?=`. */
const BASE64_SENTINEL = /^=\?base64\?(.*)\?=$/;

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;
export const HEADER_MISMATCH = -32020;
export const UNSUPPORTED_PROTOCOL_VERSION = -32022;

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

/** How long a client may keep the listing; it changes only with another build. */
const LISTING_TTL_MS = 3_600_000;

type Json = Readonly<Record<string, unknown>>;
type RequestId = string | number;

/** What a tool call answers the agent: its text and whether it is a refusal. */
export interface ToolAnswer {
  readonly text: string;
  readonly isError: boolean;
}

/** The server as a client lists it, and what serves its tool calls. */
export interface McpServer {
  readonly name: string;
  readonly version: string;
  readonly instructions: string;
  readonly tools: readonly ListedTool[];
  call(name: string, args: Json, signal: AbortSignal): Promise<ToolAnswer>;
}

/** A POST's body, its headers by lowercase name, and the client's going away. */
export interface McpRequest {
  readonly body: string;
  header(name: string): string | undefined;
  readonly signal: AbortSignal;
}

/** The HTTP status and the JSON to answer with; a null body sends none. */
export interface McpAnswer {
  readonly status: number;
  readonly body: Json | readonly Json[] | null;
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isRequestId = (value: unknown): value is RequestId =>
  typeof value === 'string' || (typeof value === 'number' && Number.isInteger(value));

function errorBody(id: RequestId | undefined, code: number, message: string, data?: Json): Json {
  const error = data === undefined ? { code, message } : { code, message, data };
  return id === undefined ? { jsonrpc: '2.0', error } : { jsonrpc: '2.0', id, error };
}

const failed = (
  status: number,
  id: RequestId | undefined,
  code: number,
  message: string,
  data?: Json,
): McpAnswer => ({ status, body: errorBody(id, code, message, data) });

const succeeded = (id: RequestId, result: Json): McpAnswer => ({
  status: HTTP_OK,
  body: { jsonrpc: '2.0', id, result },
});

/** A method's own refusal of its params; the transport took the request, so it answers 200. */
const refusedParams = (id: RequestId, message: string): McpAnswer => ({
  status: HTTP_OK,
  body: errorBody(id, INVALID_PARAMS, `Invalid params: ${message}`),
});

const ACCEPTED: McpAnswer = { status: HTTP_ACCEPTED, body: null };

/** A header value with its Base64 sentinel decoded. */
function decodedHeader(value: string | undefined): string | undefined {
  const encoded = value === undefined ? null : BASE64_SENTINEL.exec(value);
  return encoded?.[1] === undefined ? value : Buffer.from(encoded[1], 'base64').toString('utf8');
}

type Message =
  | { readonly kind: 'request'; readonly id: RequestId; readonly method: string; readonly params: Json }
  | { readonly kind: 'notification' }
  | { readonly kind: 'response' }
  | { readonly kind: 'invalid'; readonly answer: McpAnswer };

function messageOf(value: unknown): Message {
  const invalid = (id: RequestId | undefined, code: number, message: string): Message => ({
    kind: 'invalid',
    answer: failed(HTTP_BAD_REQUEST, id, code, message),
  });
  if (!isObject(value) || value.jsonrpc !== '2.0')
    return invalid(undefined, INVALID_REQUEST, 'Invalid request: not a JSON-RPC 2.0 message.');
  if (typeof value.method !== 'string') {
    if (isRequestId(value.id) && ('result' in value || 'error' in value)) return { kind: 'response' };
    return invalid(undefined, INVALID_REQUEST, 'Invalid request: no method.');
  }
  if (!('id' in value)) return { kind: 'notification' };
  if (!isRequestId(value.id))
    return invalid(undefined, INVALID_REQUEST, 'Invalid request: the id is no string or integer.');
  if (value.params !== undefined && !isObject(value.params))
    return invalid(value.id, INVALID_PARAMS, 'Invalid params: params must be an object.');
  return { kind: 'request', id: value.id, method: value.method, params: value.params ?? {} };
}

/** The revision a request speaks and whether its headers agree with it; an answer when they do not. */
function eraOf(
  request: McpRequest,
  id: RequestId,
  method: string,
  params: Json,
): { readonly modern: boolean } | McpAnswer {
  const meta = isObject(params._meta) ? params._meta : {};
  const metaVersion = meta[PROTOCOL_VERSION_META];
  const headerVersion = request.header(PROTOCOL_VERSION_HEADER);
  if (metaVersion !== undefined && typeof metaVersion !== 'string')
    return failed(
      HTTP_BAD_REQUEST,
      id,
      INVALID_PARAMS,
      `Invalid params: _meta "${PROTOCOL_VERSION_META}" is no string.`,
    );
  const requested = metaVersion ?? headerVersion ?? HEADERLESS_VERSION;
  if (!SUPPORTED_VERSIONS.includes(requested))
    return failed(HTTP_BAD_REQUEST, id, UNSUPPORTED_PROTOCOL_VERSION, 'Unsupported protocol version', {
      supported: SUPPORTED_VERSIONS,
      requested,
    });
  if (!MODERN_VERSIONS.includes(requested)) return { modern: false };
  if (metaVersion === undefined)
    return failed(
      HTTP_BAD_REQUEST,
      id,
      INVALID_PARAMS,
      `Invalid params: _meta lacks "${PROTOCOL_VERSION_META}".`,
    );
  if (!isObject(meta[CLIENT_CAPABILITIES_META]))
    return failed(
      HTTP_BAD_REQUEST,
      id,
      INVALID_PARAMS,
      `Invalid params: _meta lacks "${CLIENT_CAPABILITIES_META}".`,
    );
  const mismatch = (header: string, sent: string | undefined, body: string): McpAnswer =>
    failed(
      HTTP_BAD_REQUEST,
      id,
      HEADER_MISMATCH,
      sent === undefined
        ? `Header mismatch: ${header} is missing.`
        : `Header mismatch: ${header} "${sent}" does not match the body's "${body}".`,
    );
  if (headerVersion !== metaVersion) return mismatch('MCP-Protocol-Version', headerVersion, metaVersion);
  const sentMethod = request.header(METHOD_HEADER);
  if (sentMethod !== method) return mismatch('Mcp-Method', sentMethod, method);
  if (method === 'tools/call' && typeof params.name === 'string') {
    const sentName = decodedHeader(request.header(NAME_HEADER));
    if (sentName !== params.name) return mismatch('Mcp-Name', sentName, params.name);
  }
  return { modern: true };
}

const serverInfo = (server: McpServer): Json => ({ name: server.name, version: server.version });

/** A result in the request's revision: a modern one says it is complete and names the server. */
function resultIn(modern: boolean, server: McpServer, result: Json): Json {
  return modern
    ? { ...result, resultType: 'complete', _meta: { [SERVER_INFO_META]: serverInfo(server) } }
    : result;
}

const CACHEABLE = { ttlMs: LISTING_TTL_MS, cacheScope: 'public' } as const;
const CAPABILITIES = { tools: {} } as const;

async function answerRequest(
  server: McpServer,
  request: McpRequest,
  { id, method, params }: Extract<Message, { kind: 'request' }>,
): Promise<McpAnswer> {
  if (method === 'initialize') {
    const asked = params.protocolVersion;
    if (typeof asked !== 'string') return refusedParams(id, 'initialize needs protocolVersion.');
    const protocolVersion = LEGACY_VERSIONS.includes(asked) ? asked : LATEST_LEGACY_VERSION;
    return succeeded(id, {
      protocolVersion,
      capabilities: CAPABILITIES,
      serverInfo: serverInfo(server),
      instructions: server.instructions,
    });
  }
  const era = eraOf(request, id, method, params);
  if (!('modern' in era)) return era;
  const { modern } = era;
  switch (method) {
    case 'server/discover':
      return succeeded(
        id,
        resultIn(true, server, {
          supportedVersions: SUPPORTED_VERSIONS,
          capabilities: CAPABILITIES,
          instructions: server.instructions,
          ...CACHEABLE,
        }),
      );
    case 'ping':
      if (modern) break;
      return succeeded(id, {});
    case 'tools/list':
      if (params.cursor !== undefined) return refusedParams(id, 'no such cursor.');
      return succeeded(id, resultIn(modern, server, { tools: server.tools, ...(modern ? CACHEABLE : {}) }));
    case 'tools/call': {
      const { name } = params;
      const args = params.arguments ?? {};
      if (typeof name !== 'string' || name === '') return refusedParams(id, 'tools/call needs a name.');
      if (!isObject(args)) return refusedParams(id, 'arguments must be an object.');
      const { text, isError } = await server.call(name, args, request.signal);
      return succeeded(id, resultIn(modern, server, { content: [{ type: 'text', text }], isError }));
    }
  }
  // A modern client tells an unknown method by a 404; a handshake client may read a 404 as a lost session.
  return failed(modern ? HTTP_NOT_FOUND : HTTP_OK, id, METHOD_NOT_FOUND, `Method not found: ${method}.`);
}

async function answerMessage(server: McpServer, request: McpRequest, value: unknown): Promise<McpAnswer> {
  const message = messageOf(value);
  switch (message.kind) {
    case 'invalid':
      return message.answer;
    // The server sends no requests, so a response from the client has nothing to answer.
    case 'notification':
    case 'response':
      return ACCEPTED;
    case 'request':
      return answerRequest(server, request, message);
  }
}

async function answerBatch(
  server: McpServer,
  request: McpRequest,
  values: readonly unknown[],
): Promise<McpAnswer> {
  const version = request.header(PROTOCOL_VERSION_HEADER) ?? HEADERLESS_VERSION;
  if (version !== HEADERLESS_VERSION)
    return failed(
      HTTP_BAD_REQUEST,
      undefined,
      INVALID_REQUEST,
      `Invalid request: protocol version ${version} takes one JSON-RPC message per POST, no batch.`,
    );
  if (values.length === 0)
    return failed(HTTP_BAD_REQUEST, undefined, INVALID_REQUEST, 'Invalid request: empty batch.');
  const answers: Json[] = [];
  for (const value of values) {
    const message = messageOf(value);
    const answer =
      message.kind === 'request' && message.method === 'initialize'
        ? failed(
            HTTP_BAD_REQUEST,
            message.id,
            INVALID_REQUEST,
            'Invalid request: initialize may not be batched.',
          )
        : await answerMessage(server, request, value);
    if (isObject(answer.body)) answers.push(answer.body);
  }
  return answers.length === 0 ? ACCEPTED : { status: HTTP_OK, body: answers };
}

/** The answer to one POST to the MCP endpoint. Tool calls go to `server.call`. */
export async function answerMcp(server: McpServer, request: McpRequest): Promise<McpAnswer> {
  let value: unknown;
  try {
    value = JSON.parse(request.body);
  } catch {
    return failed(HTTP_BAD_REQUEST, undefined, PARSE_ERROR, 'Parse error: the body is no JSON.');
  }
  return Array.isArray(value) ? answerBatch(server, request, value) : answerMessage(server, request, value);
}
