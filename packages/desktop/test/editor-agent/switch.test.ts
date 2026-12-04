import { describe, expect, it } from 'vitest';
import { DEFAULT_AGENT_PORT, editorAgentPorts } from '../../src/editor-agent/switch.js';

describe('editorAgentPorts', () => {
  it('is off unless asked, then tries the default port and the ten after it, or a port the system picks', () => {
    expect(editorAgentPorts({})).toBeNull();
    expect(editorAgentPorts({ ON_EDITOR_AGENT: '0' })).toBeNull();
    const ports = editorAgentPorts({ ON_EDITOR_AGENT: '1' });
    expect(ports?.[0]).toBe(DEFAULT_AGENT_PORT);
    expect(ports).toHaveLength(11);
    expect(ports?.at(-1)).toBe(DEFAULT_AGENT_PORT + 10);
    expect(editorAgentPorts({ ON_EDITOR_AGENT: '1', ON_EDITOR_AGENT_PORT: '0' })).toEqual([0]);
    expect(editorAgentPorts({ ON_EDITOR_AGENT: '1', ON_EDITOR_AGENT_PORT: '60000' })?.[0]).toBe(60000);
    expect(editorAgentPorts({ ON_EDITOR_AGENT: '1', ON_EDITOR_AGENT_PORT: 'many' })?.[0]).toBe(
      DEFAULT_AGENT_PORT,
    );
  });
});
