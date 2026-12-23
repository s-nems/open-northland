import { describe, expect, it } from 'vitest';
import { agentOverrides, HIGHEST_PORT } from '../../src/editor-agent/switch.js';

const NAMED_PORT = 60000;

describe('agentOverrides', () => {
  it('forces the server on only for 1 and takes a port only when it is one', () => {
    expect(agentOverrides({})).toEqual({ forcedOn: false, port: null });
    expect(agentOverrides({ ON_EDITOR_AGENT: '0' }).forcedOn).toBe(false);
    expect(agentOverrides({ ON_EDITOR_AGENT: '1' }).forcedOn).toBe(true);
    expect(agentOverrides({ ON_EDITOR_AGENT_PORT: '0' }).port).toBe(0);
    expect(agentOverrides({ ON_EDITOR_AGENT_PORT: ` ${NAMED_PORT} ` }).port).toBe(NAMED_PORT);
    expect(agentOverrides({ ON_EDITOR_AGENT_PORT: 'many' }).port).toBeNull();
    expect(agentOverrides({ ON_EDITOR_AGENT_PORT: String(HIGHEST_PORT + 1) }).port).toBeNull();
  });
});
