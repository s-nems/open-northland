import { describe, expect, it } from 'vitest';
import {
  answerMcp,
  CLIENT_CAPABILITIES_META,
  HEADER_MISMATCH,
  INVALID_PARAMS,
  INVALID_REQUEST,
  LEGACY_VERSIONS,
  type McpAnswer,
  type McpServer,
  METHOD_NOT_FOUND,
  MODERN_VERSIONS,
  PARSE_ERROR,
  PROTOCOL_VERSION_META,
  UNSUPPORTED_PROTOCOL_VERSION,
} from '../../src/editor-agent/rpc.js';

const MODERN = '2026-07-28';
const TOOL = {
  name: 'get_map_overview',
  description: 'The open map.',
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true },
};

/** A server whose tool echoes what it was called with. */
function server(): McpServer & { readonly calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    name: 'northland-editor',
    version: '1.2.3',
    instructions: 'Read the map first.',
    tools: [TOOL],
    calls,
    async call(name, args) {
      calls.push({ name, args });
      return { text: `called ${name}`, isError: name === 'apply_edits' };
    },
  };
}

function post(
  mcp: McpServer,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): Promise<McpAnswer> {
  return answerMcp(mcp, {
    body: typeof body === 'string' ? body : JSON.stringify(body),
    header: (name) => headers[name],
    signal: new AbortController().signal,
  });
}

const modernMeta = { [PROTOCOL_VERSION_META]: MODERN, [CLIENT_CAPABILITIES_META]: {} };

/** A request as a 2026-07-28 client sends it, with its mirrored headers. */
function modern(mcp: McpServer, method: string, params: Readonly<Record<string, unknown>> = {}) {
  const name = typeof params.name === 'string' ? { 'mcp-name': params.name } : {};
  return post(
    mcp,
    { jsonrpc: '2.0', id: 7, method, params: { ...params, _meta: modernMeta } },
    { 'mcp-protocol-version': MODERN, 'mcp-method': method, ...name },
  );
}

function errorCode({ body }: McpAnswer): unknown {
  return body === null || !('error' in body) ? undefined : (body.error as { code: number }).code;
}

describe('the handshake revisions', () => {
  it('answer initialize with the asked version, else the newest they take, and the server', async () => {
    const mcp = server();
    for (const asked of LEGACY_VERSIONS) {
      const answer = await post(mcp, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: asked, capabilities: {}, clientInfo: { name: 'probe', version: '0' } },
      });
      expect(answer).toEqual({
        status: 200,
        body: {
          jsonrpc: '2.0',
          id: 1,
          result: {
            protocolVersion: asked,
            capabilities: { tools: {} },
            serverInfo: { name: 'northland-editor', version: '1.2.3' },
            instructions: 'Read the map first.',
          },
        },
      });
    }
    const newer = await post(mcp, {
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: { protocolVersion: MODERN },
    });
    expect(newer.body).toMatchObject({ result: { protocolVersion: LEGACY_VERSIONS[0] } });
    const without = await post(mcp, { jsonrpc: '2.0', id: 3, method: 'initialize', params: {} });
    expect(errorCode(without)).toBe(INVALID_PARAMS);
  });

  it('take notifications and client responses with 202 and no body', async () => {
    const mcp = server();
    expect(await post(mcp, { jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual({
      status: 202,
      body: null,
    });
    expect(
      await post(mcp, { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }),
    ).toEqual({
      status: 202,
      body: null,
    });
    expect(await post(mcp, { jsonrpc: '2.0', id: 4, result: {} })).toEqual({ status: 202, body: null });
  });

  it('list the tools, answer ping and call a tool, with no modern fields', async () => {
    const mcp = server();
    const headers = { 'mcp-protocol-version': '2025-06-18' };
    expect(await post(mcp, { jsonrpc: '2.0', id: 5, method: 'tools/list' }, headers)).toEqual({
      status: 200,
      body: { jsonrpc: '2.0', id: 5, result: { tools: [TOOL] } },
    });
    expect((await post(mcp, { jsonrpc: '2.0', id: 6, method: 'ping' })).body).toEqual({
      jsonrpc: '2.0',
      id: 6,
      result: {},
    });
    const called = await post(
      mcp,
      {
        jsonrpc: '2.0',
        id: 'c1',
        method: 'tools/call',
        params: { name: 'apply_edits', arguments: { ops: [] } },
      },
      headers,
    );
    expect(called.body).toEqual({
      jsonrpc: '2.0',
      id: 'c1',
      result: { content: [{ type: 'text', text: 'called apply_edits' }], isError: true },
    });
    expect(mcp.calls).toEqual([{ name: 'apply_edits', args: { ops: [] } }]);
  });

  it('send an unknown tool name to the tools, and refuse a call without a name or with other arguments', async () => {
    const mcp = server();
    const call = (id: number, params: unknown) =>
      post(mcp, { jsonrpc: '2.0', id, method: 'tools/call', params });
    expect((await call(1, { name: 'get_map' })).body).toMatchObject({ result: { isError: false } });
    expect(errorCode(await call(2, {}))).toBe(INVALID_PARAMS);
    expect(errorCode(await call(3, { name: 'get_map', arguments: [1] }))).toBe(INVALID_PARAMS);
    expect(mcp.calls).toEqual([{ name: 'get_map', args: {} }]);
  });

  it('refuse an unsupported version header with 400 and the versions they take', async () => {
    const answer = await post(
      server(),
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      {
        'mcp-protocol-version': '2024-11-05',
      },
    );
    expect(answer.status).toBe(400);
    expect(answer.body).toMatchObject({
      id: 1,
      error: {
        code: UNSUPPORTED_PROTOCOL_VERSION,
        data: { supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], requested: '2024-11-05' },
      },
    });
  });

  it('answer an unknown method in the body with 200, so a client never reads a lost session', async () => {
    const answer = await post(server(), { jsonrpc: '2.0', id: 1, method: 'resources/list' });
    expect(answer.status).toBe(200);
    expect(errorCode(answer)).toBe(METHOD_NOT_FOUND);
  });

  it('take a batch only without a version header, as 2025-03-26 did', async () => {
    const mcp = server();
    const batch = [
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_script' } },
    ];
    const answer = await post(mcp, batch);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject([
      { id: 1, result: { tools: [TOOL] } },
      { id: 2, error: { code: INVALID_REQUEST } },
      { id: 3, result: { isError: false } },
    ]);
    expect(await post(mcp, [{ jsonrpc: '2.0', method: 'notifications/initialized' }])).toEqual({
      status: 202,
      body: null,
    });
    expect(errorCode(await post(mcp, []))).toBe(INVALID_REQUEST);
    const later = await post(mcp, batch, { 'mcp-protocol-version': '2025-06-18' });
    expect(later.status).toBe(400);
    expect(errorCode(later)).toBe(INVALID_REQUEST);
  });
});

describe('the stateless revision', () => {
  it('discovers the versions, capabilities and instructions without a handshake', async () => {
    expect((await modern(server(), 'server/discover')).body).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: {
        supportedVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
        capabilities: { tools: {} },
        instructions: 'Read the map first.',
        ttlMs: expect.any(Number),
        cacheScope: 'public',
        resultType: 'complete',
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'northland-editor', version: '1.2.3' } },
      },
    });
  });

  it('lists and calls with resultType and the server on every result', async () => {
    const mcp = server();
    const listed = await modern(mcp, 'tools/list');
    expect(listed.body).toMatchObject({
      result: { tools: [TOOL], resultType: 'complete', cacheScope: 'public' },
    });
    const called = await modern(mcp, 'tools/call', {
      name: 'get_map_overview',
      arguments: { scope: 'main' },
    });
    expect(called).toEqual({
      status: 200,
      body: {
        jsonrpc: '2.0',
        id: 7,
        result: {
          content: [{ type: 'text', text: 'called get_map_overview' }],
          isError: false,
          resultType: 'complete',
          _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'northland-editor', version: '1.2.3' } },
        },
      },
    });
  });

  it('answers an unknown method and the removed ping with 404', async () => {
    for (const method of ['resources/list', 'ping']) {
      const answer = await modern(server(), method);
      expect(answer.status).toBe(404);
      expect(errorCode(answer)).toBe(METHOD_NOT_FOUND);
    }
  });

  it('refuses headers that do not match the body, missing ones included, with 400', async () => {
    const mcp = server();
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'read_script', _meta: modernMeta },
    };
    const full = { 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/call', 'mcp-name': 'read_script' };
    const encodedName = `=?base64?${Buffer.from('read_script').toString('base64')}?=`;
    expect((await post(mcp, body, { ...full, 'mcp-name': encodedName })).status).toBe(200);
    for (const headers of [
      { ...full, 'mcp-protocol-version': undefined },
      { ...full, 'mcp-method': 'tools/list' },
      { ...full, 'mcp-name': undefined },
      { ...full, 'mcp-name': 'find_things' },
    ]) {
      const sent = Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined));
      const answer = await post(mcp, body, sent as Record<string, string>);
      expect(answer.status).toBe(400);
      expect(errorCode(answer)).toBe(HEADER_MISMATCH);
    }
    expect(mcp.calls).toHaveLength(1);
  });

  it('refuses a request without the version or the capabilities in _meta, and a version it does not take', async () => {
    const mcp = server();
    const headers = { 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/list' };
    const missing = await post(mcp, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers);
    expect([missing.status, errorCode(missing)]).toEqual([400, INVALID_PARAMS]);
    const noCapabilities = await post(
      mcp,
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { [PROTOCOL_VERSION_META]: MODERN } } },
      headers,
    );
    expect([noCapabilities.status, errorCode(noCapabilities)]).toEqual([400, INVALID_PARAMS]);
    const future = await post(
      mcp,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: { _meta: { ...modernMeta, [PROTOCOL_VERSION_META]: '2099-01-01' } },
      },
      { ...headers, 'mcp-protocol-version': '2099-01-01' },
    );
    expect([future.status, errorCode(future)]).toEqual([400, UNSUPPORTED_PROTOCOL_VERSION]);
  });
});

describe('malformed messages', () => {
  it('answer bad JSON and invalid requests with 400 and the JSON-RPC error codes', async () => {
    const mcp = server();
    const parse = await post(mcp, '{"jsonrpc": "2.0",');
    expect(parse).toEqual({
      status: 400,
      body: { jsonrpc: '2.0', error: { code: PARSE_ERROR, message: expect.any(String) } },
    });
    for (const message of [
      { id: 1, method: 'tools/list' },
      { jsonrpc: '2.0', id: 1 },
      { jsonrpc: '2.0', id: null, method: 'tools/list' },
      { jsonrpc: '2.0', id: 1.5, method: 'tools/list' },
      '"tools/list"',
    ]) {
      const answer = await post(mcp, message);
      expect([answer.status, errorCode(answer)]).toEqual([400, INVALID_REQUEST]);
    }
    const arrayParams = await post(mcp, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: [1] });
    expect([arrayParams.status, errorCode(arrayParams)]).toEqual([400, INVALID_PARAMS]);
  });
});
