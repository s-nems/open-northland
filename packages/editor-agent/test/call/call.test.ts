import { describe, expect, it } from 'vitest';
import { openCall, refusedOnMap, replied } from '../../src/call/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentPorts } from '../support/agent-map.js';

describe('openCall', () => {
  it("heads a write's scope refusal with the map and its rev while a map is open", () => {
    const opened = openCall(agentPorts(), createAgentSession(), undefined, 'write');
    expect(opened).toMatchObject({
      ok: false,
      reply: {
        isError: true,
        text: 'map "Dolina" | rev 0\nscopeRequired  This map has sub-maps: pass scope, one of "main", "s1".',
      },
    });
    expect(refusedOnMap(agentPorts(null), createAgentSession(), 'badArgument  x').text).toBe(
      'badArgument  x',
    );
  });

  it('reads the main map of a map with sub-maps where a read names no scope, and says so', () => {
    const opened = openCall(agentPorts(), createAgentSession(), undefined, 'read');
    expect(opened).toMatchObject({ ok: true, call: { scope: null, defaulted: true } });
    if (!opened.ok) return;
    expect(replied(opened.call, 'body').text).toBe(
      'map "Dolina" | scope main (by default; pass scope, one of "main", "s1", to read another) | rev 0\nbody',
    );
    const named = openCall(agentPorts(), createAgentSession(), 'main', 'read');
    expect(named).toMatchObject({ ok: true, call: { defaulted: false } });
  });
});
